# Seguridad del club

Revisión de correcciones: 24 de diciembre de 2026.

## Administradores y doble factor

El área `/socios/` exige TOTP a los administradores. La primera entrada presenta
la vinculación con una aplicación de autenticación; las siguientes solicitan su
código. El QR y la clave manual se muestran solo durante la vinculación y no se
guardan en archivos, registros ni en el repositorio.

La migración `socios-app/supabase/migrations/20261224203144_enforce_admin_mfa.sql`
exige un JWT verificado por Supabase con nivel `aal2` en la función compartida
`club_private.approved_role()`. Un administrador sin segundo factor puede leer
su propio perfil para completar la vinculación, pero no obtiene permisos de
administración ni acceso a las rutas o chats. Socios y organizadores conservan
su acceso habitual. Las colas internas siguen reservadas al servidor.

La vinculación personal requiere introducir un código válido del autenticador.
No se puede dar por completada hasta que el usuario termine ese paso. Si pierde
su dispositivo, la recuperación requiere la clave guardada en su gestor o la
intervención del titular del proyecto en el panel de Supabase. No hay un acceso
alternativo que omita el segundo factor.

## Políticas de las páginas

`node tools/build-security.mjs` actualiza las políticas CSP y Referrer-Policy en
las páginas de producción. Hay que ejecutarlo al modificar scripts incrustados
en HTML. `node tools/build-security.mjs --check` comprueba que las huellas siguen
vigentes y se ejecuta en Actions. Vite genera la política de Socios en cada
compilación. Los scripts incrustados autorizados utilizan SHA-256; no se permite
`unsafe-inline` para scripts, manejadores HTML ni `eval`. Los estilos en línea se
conservan por compatibilidad con los diseños y los mapas Leaflet.

Una CSP en HTML no sustituye todas las cabeceras HTTP. GitHub Pages no permite
configurar directamente `frame-ancestors`, `X-Frame-Options`,
`X-Content-Type-Options`, HSTS ni Permissions-Policy. Para completarlas se
necesita configurar una capa de entrega compatible delante del mismo origen.
No se ha cambiado el alojamiento ni el DNS.

## Contraseñas filtradas

La protección contra contraseñas filtradas se configura en Supabase Dashboard,
Authentication, Sign In / Providers, Email. Requiere acceso al panel y un plan
que admita esa función. Una sesión del conector SQL no permite activar esta
opción. No considerar este punto corregido sin verificar la configuración o el
aviso del asesor de seguridad.

## Dependencias y validación

Vite está fijado en 6.4.6 y el lockfile incluye esbuild 0.25.12 y source-map-js
1.3.0. Se han verificado `npm audit` completo y de producción sin vulnerabilidades
conocidas en la fecha de esta revisión. Actions repite la auditoría al construir
Socios. Esto no es una garantía contra vulnerabilidades futuras.

Pruebas: `cd socios-app && npm ci && npm test && npm run build`.
La suite incluye pruebas SQL/RLS que deniegan privilegios de administrador con
`aal1` o sin la declaración `aal`, y pruebas de la interfaz de alta/verificación
TOTP, errores y acceso solo después de comprobar `aal2`.
