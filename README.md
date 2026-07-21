# TaskyHome

Repositorio inicial para TaskyHome — aplicación para centralizar servicios para el hogar.

Estructura incluida en este commit:
- functions/: Cloud Functions (MercadoPago integration, notifications, moderation)
- flutter/: scaffold inicial de la app Flutter (web, android, ios)
- README.md: guía rápida de setup

IMPORTANTE: Antes de desplegar funciones, configura variables con `firebase functions:config:set` (ver README en /functions/README.md y en la raíz).

---

Siguientes pasos rápidos:
1. Crear proyecto en Firebase y añadir app(s) (Android/iOS/Web).
2. Configurar Authentication (Email/Password, Phone).
3. Añadir credenciales MercadoPago (sandbox) en functions config.
4. Ejecutar `firebase deploy --only functions` y luego `flutter run` en /flutter.

Platform fee (comisión de la app)
- La app cobra una comisión por prestación del 5% sobre el precio del servicio (configurable).
- Esta comisión se aplica automáticamente al confirmar el pago en MercadoPago (webhook) y se guarda en el registro de pagos/transactions.
- Para cambiar el porcentaje, configura la variable de entorno en Firebase Functions:
  firebase functions:config:set app.platform_fee_percent="5"

Payouts y forma de pago
- Esta integración conserva el total pagado en la cuenta conectada de MercadoPago asociada al proyecto. El pago al prestador (provider) se realiza fuera de este flujo (payout manual o mediante integraciones de MercadoPago para marketplaces). La app almacena provider_amount y platform_amount en Firestore para uso en conciliación y pagos posteriores.

Variables/credenciales que debes configurar
- MercadoPago sandbox ACCESS_TOKEN:
  firebase functions:config:set mercadopago.access_token="MP_SANDBOX_ACCESS_TOKEN"
- URLs del frontend para retorno:
  firebase functions:config:set app.frontend_success_url="https://your-app/success"
  firebase functions:config:set app.frontend_failure_url="https://your-app/failure"
  firebase functions:config:set app.frontend_pending_url="https://your-app/pending"
- Webhook URL (la función desplegada):
  firebase functions:config:set app.mercadopago_webhook_url="https://us-central1-<project>.cloudfunctions.net/mercadopagoWebhookHandler"
- (Opcional) admin phone for SMS notifications:
  firebase functions:config:set app.admin_phone="+57...