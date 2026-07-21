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

