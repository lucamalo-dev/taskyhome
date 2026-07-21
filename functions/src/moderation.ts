import * as admin from 'firebase-admin';
import { firestore } from 'firebase-admin';

const BAD_WORDS = ['malaPalabra1','malaPalabra2'];

export async function moderateReview(snapshot: firestore.DocumentSnapshot, context: any) {
  const review = snapshot.data();
  if (!review) return;
  const text = (review.comment || '').toLowerCase();
  const flagged = BAD_WORDS.some(w => text.includes(w));
  if (flagged) {
    await snapshot.ref.update({ flagged: true, moderated: false });
    await admin.firestore().collection('moderation_flags').add({
      entity_type: 'review',
      entity_id: snapshot.id,
      reporter_id: null,
      reason: 'Auto-flag: palabra prohibida',
      status: 'open',
      created_at: admin.firestore.FieldValue.serverTimestamp()
    });
  }
}
