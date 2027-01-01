# Cobros de Grupo Da Vinci

## Qué mide el panel

La web cobra mediante Checkout Pro (preferencia, redirección a init_point y eventos payment).
El evaluador que solicita un identificador ORDTST mide Checkout API / Orders. No acredita
la calidad de Checkout Pro. Para evaluar producción, seleccionar la integración correspondiente
en Tus integraciones y comprobar que la aplicación es la que recibe las ventas.

## Prueba de Orders sin dinero real

Desde la raíz, instalar las dependencias con npm ci y npm ci --prefix payments.
Se requiere Chrome. Inyectar por entorno MP_TEST_PUBLIC_KEY, MP_TEST_CARD, MP_TEST_CVV,
MP_TEST_EXP (MMAA), MP_ACCESS_TOKEN de prueba y, opcionalmente, MP_TEST_RESULT=OTHE
para el escenario rechazado. Usar exclusivamente los datos de prueba del panel de Perú.
Ejecutar node payments/quality.mjs. El script verifica al vendedor de prueba antes de
solicitar un token con los campos seguros de MercadoPago.js V2. No se incluye en producción.

Para medir, usar el ORDTST aprobado de los últimos siete días y guardar el resultado
mostrado en el panel. No usar el número de operación de una venta real. El comprador de prueba se registra localmente una sola vez en .env.quality.sqlite.
En Webhooks → Prueba seleccionar Order (Mercado Pago), URL
https://grupodavinci.lat/pagar/notify-orders. El servicio usa MP_ORDERS_TEST_TOKEN
y MP_ORDERS_WEBHOOK_SECRET (en su ausencia, la firma de la aplicación).
Verificar que el evento figure en el panel y en mp_sandbox.notifications; los datos de
prueba no se incluyen en las cobranzas. No cambiar el evento Pagos en Producción.
No inventar fechas, historial de compra ni identificadores de partners.
La API /v1/orders de Perú respondió HTTP 400 unsupported_properties para
additional_info.payer.registration_date: el objeto payer no se admite en additional_info.
MP_TEST_REGISTRATION=1 permite reproducir el diagnóstico solo con el comprador local
de prueba. No activarlo para la medición normal hasta que Mercado Pago confirme el esquema.
La prueba de firma desde el servidor no equivale a recibir un evento del proveedor.

## Despliegue y verificación

- El servicio usa live.env para MP_ACCESS_TOKEN, MP_PUBLIC_KEY, MP_WEBHOOK_SECRET,
  PUBLIC_SUPABASE_URL y PUBLIC_SUPABASE_PUBLISHABLE_KEY y pg.env para POSTGRES_PASSWORD.
  Mantenerlos fuera del repositorio, accesibles solo por el operador.
- Antes de cambiar de vendedor revisar los identificadores permitidos en server.mjs y
  database.mjs, el dominio de retorno, el país, moneda y descriptor. El esquema live
  debe existir en PostgreSQL. No mezclar vendedores ni entornos.
- Ejecutar node --test payments/*.test.mjs y las pruebas de PostgreSQL en un esquema
  aislado checkout_test con PGOPTIONS="-c search_path=checkout_test". Nunca usar live para pruebas.
- Desde la raíz, python payments/package.py empaqueta la aplicación sin secretos.
  Tras extraer en el servidor, docker compose up -d --build checkout. Verificar /pagar/.
- En Webhooks de producción, evento Pagos y URL https://grupodavinci.lat/pagar/notify.
  Verificar una notificación firmada con un pago del mismo vendedor, la repetición y
  el rechazo de firmas incorrectas. Conciliar con el historial sin repetir cobros.
- Los registros indican si se adjuntó el dispositivo sin imprimir el identificador.
  Comparar el historial con el reporte de Mercado Pago para comisiones y liquidaciones;
  el Excel de la web muestra importes brutos, no el neto liquidado.

