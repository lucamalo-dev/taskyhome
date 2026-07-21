import { https } from 'firebase-functions';
import * as admin from 'firebase-admin';
import fetch from 'node-fetch';

const MP_ACCESS_TOKEN = functions.config().mercadopago?.access_token;
const MP_BASE = 'https://api.mercadopago.com';
const DEFAULT_PLATFORM_FEE_PERCENT = 5; // 5%

// Helper to send FCM notifications (simple)
async function sendFcmNotification(uids: string[], title: string, body: string, data: any = {}) {
  if (!uids || uids.length === 0) return;
  const tokens: string[] = [];
  for (const uid of uids) {
    try {
      const udoc = await admin.firestore().doc(`users/${uid}`).get();
      const udata = udoc.data();
      if (udata && Array.isArray(udata.fcm_tokens)) tokens.push(...udata.fcm_tokens);
    } catch (e) {
      console.warn('Error fetching user tokens for', uid, e);
    }
  }
  if (tokens.length === 0) return;
  const payload: any = { notification: { title, body }, data };
  await admin.messaging().sendToDevice(tokens, payload);
}

export async function createMercadoPreference(data: any, context: any) {
  if (!context.auth) throw new https.HttpsError('unauthenticated', 'auth required');
  const { bookingId } = data;
  if (!bookingId) throw new https.HttpsError('invalid-argument', 'bookingId required');

  const bookingSnap = await admin.firestore().doc(`bookings/${bookingId}`).get();
  if (!bookingSnap.exists) throw new https.HttpsError('not-found', 'booking not found');
  const booking = bookingSnap.data();

  const preference = {
    items: [
      {
        title: `Servicio: ${booking.category_id}`,
        quantity: 1,
        currency_id: 'COP',
        unit_price: booking.price
      }
    ],
    external_reference: bookingId,
    back_urls: {
      success: functions.config().app?.frontend_success_url || 'https://your-app/success',
      failure: functions.config().app?.frontend_failure_url || 'https://your-app/failure',
      pending: functions.config().app?.frontend_pending_url || 'https://your-app/pending'
    },
    notification_url: functions.config().app?.mercadopago_webhook_url || ''
  };

  if (!MP_ACCESS_TOKEN) {
    throw new https.HttpsError('failed-precondition', 'MercadoPago access token not configured. Set via firebase functions:config:set mercadopago.access_token="..."');
  }

  const res = await fetch(`${MP_BASE}/checkout/preferences?access_token=${MP_ACCESS_TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preference)
  });

  if (!res.ok) {
    const text = await res.text();
    throw new https.HttpsError('internal', `MP error: ${text}`);
  }

  const json = await res.json();

  const paymentRef = admin.firestore().collection('payments').doc();
  await paymentRef.set({
    booking_id: bookingId,
    gateway: 'mercadopago',
    gateway_preference_id: json.id,
    gateway_init_point: json.init_point,
    status: 'pending',
    created_at: admin.firestore.FieldValue.serverTimestamp()
  });

  return { init_point: json.init_point, preference_id: json.id };
}

/**
 * MercadoPago webhook handler (improves on placeholder):
 * - Fetches payment details from MP using payment id received in notification
 * - Resolves bookingId (external_reference) via merchant_order or preference_id
 * - Computes platform_fee and provider_amount
 * - Updates payments collection and bookings document
 * - Sends notifications to user and provider
 */
export async function mercadopagoWebhook(req: any, res: any) {
  try {
    if (!MP_ACCESS_TOKEN) {
      console.error('MP access token not configured');
      return res.status(500).send('mp_not_configured');
    }

    const body = req.method === 'POST' ? req.body : req.query;
    console.log('MP webhook received body:', JSON.stringify(body));

    // Extract potential payment id from different payload shapes
    let paymentId: string | undefined;
    if (body.id) paymentId = body.id;
    if (!paymentId && body.data?.id) paymentId = body.data.id;
    if (!paymentId && body['collection_id']) paymentId = body['collection_id'];

    if (!paymentId) {
      console.warn('No payment id found in webhook body');
      return res.status(400).send('no_payment_id');
    }

    // Fetch payment details from MP
    const payRes = await fetch(`${MP_BASE}/v1/payments/${paymentId}?access_token=${MP_ACCESS_TOKEN}`);
    if (!payRes.ok) {
      const text = await payRes.text();
      console.error('Error fetching payment from MP:', text);
      return res.status(500).send('mp_fetch_error');
    }
    const payment = await payRes.json();
    console.log('MP payment detail:', JSON.stringify(payment));

    // Determine bookingId (external_reference). It may be in merchant_order or preference or payment.external_reference
    let bookingId: string | undefined;
    // 1) If payment.order.id exists, fetch merchant_order
    if (payment.order && payment.order.id) {
      const orderId = payment.order.id;
      const orderRes = await fetch(`${MP_BASE}/merchant_orders/${orderId}?access_token=${MP_ACCESS_TOKEN}`);
      if (orderRes.ok) {
        const order = await orderRes.json();
        // merchant_order.external_reference was set to bookingId when creating preference
        bookingId = order.external_reference || order.external_reference?.toString();
        // Sometimes payments are nested; check order.payments or items
      } else {
        console.warn('Could not fetch merchant_order for id', orderId);
      }
    }

    // 2) If not found, check payment.preference_id and lookup payments collection
    if (!bookingId && payment.preference_id) {
      const paymentsQuery = await admin.firestore().collection('payments').where('gateway_preference_id', '==', payment.preference_id).limit(1).get();
      if (!paymentsQuery.empty) {
        const pdoc = paymentsQuery.docs[0];
        bookingId = pdoc.data().booking_id;
      }
    }

    // 3) As fallback, check payment.external_reference (if present)
    if (!bookingId && payment.external_reference) {
      bookingId = payment.external_reference;
    }

    // If still no bookingId, try find payment record by preference id from notifications
    if (!bookingId) {
      console.warn('bookingId not resolved from payment/preference/merchant_order');
      // Still proceed but we may not be able to update booking. We'll create/update payment record only.
    }

    const status = (payment.status || '').toString().toLowerCase();
    const approved = status === 'approved' || status === 'paid' || (payment.status_detail === 'accredited');
    const transactionAmount = Number(payment.transaction_amount || payment.transaction_amount ?? 0);

    // Compute fees
    const platformFeePercent = Number(functions.config().app?.platform_fee_percent) || DEFAULT_PLATFORM_FEE_PERCENT;
    const platformFee = Math.round((transactionAmount * platformFeePercent) / 100);
    const providerAmount = Math.round(transactionAmount - platformFee);

    // Update or create payment record in Firestore
    let paymentDocRef = null;
    // Try find by payment id stored previously
    const existingByPayment = await admin.firestore().collection('payments').where('payment_gateway_id', '==', paymentId).limit(1).get();
    if (!existingByPayment.empty) {
      paymentDocRef = existingByPayment.docs[0].ref;
    } else {
      // Try find by gateway_preference_id
      if (payment.preference_id) {
        const q = await admin.firestore().collection('payments').where('gateway_preference_id', '==', payment.preference_id).limit(1).get();
        if (!q.empty) paymentDocRef = q.docs[0].ref;
      }
    }

    if (!paymentDocRef) {
      // create new payment doc
      paymentDocRef = admin.firestore().collection('payments').doc();
    }

    const paymentRecord: any = {
      gateway: 'mercadopago',
      payment_gateway_id: paymentId,
      gateway_preference_id: payment.preference_id || null,
      status: approved ? 'paid' : (status || 'unknown'),
      transaction_amount: transactionAmount,
      platform_amount: platformFee,
      provider_amount: providerAmount,
      raw: payment,
      updated_at: admin.firestore.FieldValue.serverTimestamp()
    };

    if (bookingId) paymentRecord.booking_id = bookingId;

    await paymentDocRef.set(paymentRecord, { merge: true });

    // If payment approved and bookingId available -> update booking
    if (approved && bookingId) {
      const bookingRef = admin.firestore().doc(`bookings/${bookingId}`);
      const bookingSnap = await bookingRef.get();
      if (bookingSnap.exists) {
        await bookingRef.update({
          payment_status: 'paid',
          status: 'paid',
          updated_at: admin.firestore.FieldValue.serverTimestamp()
        });

        // Also update payments doc to include provider_id and user_id if available
        const bookingData = bookingSnap.data();
        await paymentDocRef.set({ provider_id: bookingData.provider_id, user_id: bookingData.user_id }, { merge: true });

        // Optionally: create a transaction record (payout bookkeeping)
        await admin.firestore().collection('transactions').add({
          booking_id: bookingId,
          payment_id: paymentDocRef.id,
          user_id: bookingData.user_id,
          provider_id: bookingData.provider_id,
          gross_amount: transactionAmount,
          platform_fee: platformFee,
          provider_amount: providerAmount,
          currency: payment.currency_id || 'COP',
          status: 'settled',
          created_at: admin.firestore.FieldValue.serverTimestamp()
        });

        // Notify user and provider via FCM
        await sendFcmNotification([bookingData.user_id], 'Pago recibido', `Tu pago de ${transactionAmount} COP fue procesado correctamente.`, { bookingId });
        await sendFcmNotification([bookingData.provider_id], 'Reserva pagada', `La reserva ${bookingId} ha sido pagada.`, { bookingId });

        // Optionally: send SMS to admin about KYC or transactions if configured (Twilio)
        const adminPhone = functions.config().app?.admin_phone;
        if (adminPhone) {
          // send SMS via Twilio (not implemented here) - placeholder
          console.log('Would send SMS to admin at', adminPhone);
        }
      } else {
        console.warn('Booking not found for bookingId', bookingId);
      }
    }

    return res.status(200).send('ok');
  } catch (err) {
    console.error('Error processing MP webhook', err);
    return res.status(500).send('error');
  }
}
