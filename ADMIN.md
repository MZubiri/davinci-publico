# Panel editorial de Grupo Da Vinci

## Probar sin credenciales

Usa Node compatible con Astro 7, ejecuta `npm ci` y `npm run dev`. Abre la ruta /admin/ en localhost. Sin las variables de Supabase solo existe una simulación en memoria. No se publican datos ni se suben archivos. En dominios externos se desactiva la simulación.

## Conectar un proyecto Supabase

1. En el SQL Editor de un proyecto dedicado ejecuta una vez [la migración](supabase/migrations/202612290001_cms.sql). Crea diez secciones, permisos y el bucket público web-media.
2. Desactiva el registro público en Auth y crea usuarios con correo y contraseña desde Authentication → Users. Copia el UUID de cada cuenta. En SQL Editor asigna el rol sustituyendo el UUID:
```sql
insert into public.web_staff (user_id,role)
values ('UUID-DE-LA-CUENTA','admin')
on conflict(user_id) do update set role=excluded.role;
```
Usa editor para quienes no deban editar pagos ni contacto. Para quitar acceso borra la fila en web_staff. Solo la administración del proyecto debe poder cambiar roles.
3. En un archivo local .env ignorado por Git configura:
```
PUBLIC_SUPABASE_URL=https://TU-PROYECTO.supabase.co
PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```
No uses service_role, claves secretas ni contraseñas en el frontend. Reinicia el servidor.
4. Comprueba el inicio de sesión, la vista previa y los permisos. Los archivos se suben **al seleccionarlos**, incluso si luego descartas la edición. Solo material público, nunca comprobantes o documentos personales. Máximo 5 MB por archivo. Elimina manualmente archivos obsoletos solo tras verificar que no estén en uso.
5. Para GitHub Pages genera el sitio con `$env:PAGES_BASE='/davinci-publico/'; npm run build` en PowerShell y publica el contenido de dist con un archivo .nojekyll en la rama gh-pages. La ruta será /davinci-publico/admin/. No publiques .env. Las modificaciones de contenido posteriores no requieren recompilar.

## Uso

Selecciona una sección, edita los campos, comprueba la vista previa y publica. Se guarda una sección por vez. Si otro usuario publicó primero, copia tu texto y recarga antes de volver a editar. Los visitantes ven los cambios al recargar con JavaScript activo. El HTML inicial y el contenido sin conexión vienen de la versión estática. Con Supabase configurado las cuentas de pago permanecen ocultas si no carga la información.

## Pruebas

- `npm test` y `npm run build`: tipos y compilación.
- `node cms-test.mjs`: PostgreSQL local en memoria con roles y tablas auxiliares de Supabase simulados, sin acceso remoto.
- Sin variables de Supabase, inicia `npm run preview -- --port 4331` y ejecuta `node verify-admin.mjs` con Chrome instalado.
