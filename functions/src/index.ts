import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';
import { createMercadoPreference, mercadopagoWebhook } from './payments';
import { onMessageCreated, onBookingStatusChanged } from './notifications';
import { moderateReview } from './moderation';

admin.initializeApp();

export const createPreference = functions.https.onCall(createMercadoPreference);
export const mercadopagoWebhookHandler = functions.https.onRequest(mercadopagoWebhook);

export const messageOnCreate = functions.firestore
  .document('chats/{chatId}/messages/{msgId}')
  .onCreate(onMessageCreated);

export const bookingOnUpdate = functions.firestore
  .document('bookings/{bookingId}')
  .onUpdate(onBookingStatusChanged);

export const reviewOnCreate = functions.firestore
  .document('reviews/{reviewId}')
  .onCreate(moderateReview);
