# Avisos push del club

El área de socios ofrece «Avisos en tu móvil». La suscripción se activa solo al pulsar el botón y conceder permiso. Cada dispositivo puede elegir rutas, chats de sus salidas y, para administradores, solicitudes pendientes. En iOS/iPadOS se debe abrir la app añadida a la pantalla de inicio.

## Despliegue

1. Aplicar `007_web_push.sql` tras las migraciones anteriores. No importa históricos a la cola.
2. Desplegar `functions/push-club/index.ts` como `push-club`, sin validación JWT de plataforma: GET solo entrega la clave pública y POST valida `x-webhook-secret` contra `WEBHOOK_SECRET`. Usa las variables Supabase predeterminadas. Nunca se entrega la clave privada al cliente.
3. Programar `push-club` cada minuto, con el mismo encabezado secreto del cron existente `avisos-club`, cambiando solo el nombre y la URL del endpoint. No imprimir el comando del cron porque contiene su autenticación.
4. Publicar `sw.js` y compilar `socios-app` mediante su workflow. El service worker conserva su alcance raíz y sus mejoras existentes.

Las claves VAPID se generan una sola vez y se guardan en `club_private.push_config`, sin permisos para anon/authenticated. Las funciones de claves y reclamación son SECURITY INVOKER, accesibles solo con service_role. No rotar claves sin planificar la resuscripción de los dispositivos.

La cola push es independiente de los correos; sus disparadores aprovechan los destinatarios ya calculados en las colas de rutas/chat y administración. No se envía al autor del chat. Los chats conservan la agrupación de cinco minutos del sistema existente, pero la primera entrega push se procesa en el siguiente ciclo, sin esperar al correo.

Al reclamar trabajos se revalidan perfil aprobado, rol administrativo, preferencias, estado de ruta y pertenencia al chat. Las bajas de dispositivos eliminan sus trabajos. Los endpoints 404/410 se retiran automáticamente; otros fallos tienen hasta cinco intentos, con cinco minutos entre ellos. Los mensajes pendientes caducan tras 24 horas. Se admiten solo servicios push conocidos por HTTPS y se rechazan redirecciones.

Los envíos usan cifrado Web Push y TTL de una hora. En la pantalla bloqueada solo se muestra el título de la ruta o un aviso genérico de solicitud, sin cuerpos de chats ni correos personales. En el canal privado, el click abre socios y, para chat, la conversación si conserva acceso.

## Verificación

`npm test` incluye pruebas de RLS/propiedad, usuarios pendientes, permisos de claves, colas, reclamación exclusiva, revocación, expiración, reintentos, service worker y destinos seguros. Las pruebas no envían notificaciones reales a socios. Para comprobar un móvil real, su propietario debe pulsar «Activar avisos»: se muestra una confirmación local. La entrega remota final requiere una suscripción real y un evento posterior del club.

## News público sin cuenta

La migración `20261208172628_public_news_push.sql` crea dispositivos públicos independientes de `profiles` y de las suscripciones de Socios. `news-push` ofrece clave pública y operaciones limitadas de alta, estado, prueba y baja, con origen restringido, prueba de posesión de las dos claves del dispositivo, tamaño máximo de petición y límite por hash salado de IP. No admite textos ni destinos arbitrarios ni permite enviar campañas desde el navegador.

Los dispositivos se guardan en esquema privado. Las colas y RPC solo son accesibles a service_role. `push-club` procesa ambas colas con arrendamientos separados, reintentos y retirada por 404/410. `club_sync_news` encola News únicamente para los dispositivos públicos, sin depender de un perfil.

`assets/news-push.js` muestra la activación pública en Inicio y News. Compartir la suscripción física del navegador con Socios no comparte preferencias: cerrar sesión o desactivar avisos privados borra solo la asociación privada; desactivar News borra solo el dispositivo público. No se llama a `PushSubscription.unsubscribe()` desde los ajustes privados para evitar cortar el canal público.

Desplegar `news-push/index.ts` y `push-club/index.ts` incluyendo `_shared/push-endpoint.ts`. No cambiar VAPID: ambos canales reutilizan la pareja persistente existente. No hay un nuevo cron: el existente `push-club` procesa también News.
