import * as admin from 'firebase-admin';
import { firestore } from 'firebase-admin';

export async function onMessageCreated(snapshot: firestore.DocumentSnapshot, context: any) {
  const msg = snapshot.data();
  const chatId = context.params.chatId;
  const chatSnap = await admin.firestore().doc(`chats/${chatId}`).get();
  const chat = chatSnap.data();
  const recipient = chat?.participants?.find((p: string) => p !== msg.sender_id);
  if (!recipient) return;
  const userSnap = await admin.firestore().doc(`users/${recipient}`).get();
  const user = userSnap.data();
  const tokens = user?.fcm_tokens || [];
  if (!tokens || tokens.length === 0) return;

  const payload = {
    notification: {
      title: 'Nuevo mensaje',
      body: msg.text || 'Te han enviado un mensaje'
    },
    data: { chatId }
  };

  await admin.messaging().sendToDevice(tokens, payload);
}

export async function onBookingStatusChanged(change: firestore.DocumentSnapshot, context: any) {
  const before = change.before.data();
  const after = change.after.data();
  if (!before || !after) return;

  if (before.status !== after.status) {
    const userSnap = await admin.firestore().doc(`users/${after.user_id}`).get();
    const providerSnap = await admin.firestore().doc(`users/${after.provider_id}`).get();
    const userTokens = userSnap.data()?.fcm_tokens || [];
    const providerTokens = providerSnap.data()?.fcm_tokens || [];

    const payloadUser = { notification: { title: 'Cambio en tu reserva', body: `Estado: ${after.status}` } };
    const payloadProvider = { notification: { title: 'Reserva actualizada', body: `Estado: ${after.status}` } };

    if (userTokens.length) await admin.messaging().sendToDevice(userTokens, payloadUser);
    if (providerTokens.length) await admin.messaging().sendToDevice(providerTokens, payloadProvider);

    // Optionally: send SMS via Twilio (configure Twilio creds in functions config)
  }
}
