import { https } from 'firebase-functions';
import * as admin from 'firebase-admin';
import fetch from 'node-fetch';

const MP_ACCESS_TOKEN = functions.config().mercadopago?.access_token;
const MP_BASE = 'https://api.mercadopago.com';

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

export async function mercadopagoWebhook(req: any, res: any) {
  try {
    const body = req.method === 'POST' ? req.body : {};
    console.log('MP webhook body:', body);

    // MercadoPago can send different notification types. Handle payment notifications.
    // This is a placeholder: you must validate and fetch payment details from MP.

    // Example: if body.type == 'payment' or body.topic == 'payment'
    // Fetch payment details: GET /v1/payments/{id}?access_token=...

    // TODO: implement proper verification and update Firestore payments and bookings accordingly.

    res.status(200).send('ok');
  } catch (err) {
    console.error('Webhook error', err);
    res.status(500).send('error');
  }
}
