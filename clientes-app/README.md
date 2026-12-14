# 🛒 Marjus Pedidos — app de clientes (Play Store)

App de Android para los clientes de OTC: catálogo, promociones (rascadito y ruleta), carrito, mis pedidos
(cancelar / modificar / pedir de nuevo) y **notificaciones** en lugar del WhatsApp de promociones.

- **Paquete:** `mx.jmd.marjuspedidos` · **Nombre:** Marjus Pedidos
- **Hecha con:** React + Vite + Capacitor 8 (Android 7 en adelante, apunta a Android 16 = API 36, lo que pide Play Store desde ago-2026)
- **Servidor:** el mismo `/api/otc` de SMART-TRACK (Vercel). No hay servidor nuevo.
- **Entrada:** código de cliente (base `clientes_ruta` o `clientes_otc`). Si ya tiene número registrado, le llega un código de 6 números
  por WhatsApp a ese número. Si no tiene, registra su número y se valida con el código que le llega ahí (queda dado de alta en
  `clientes_otc` con origen `app`). Para cambiar de número escribe el registrado y el nuevo; el código llega al nuevo.

> ⚠️ **Sin tabaco.** Google Play prohíbe apps que vendan o promocionen tabaco. La app NO muestra la categoría
> `Cigarros` (variable `OTC_APP_EXCLUIR`) y el servidor rechaza esos productos en pedidos de la app y avisos que
> mencionen cigarros. Revisa que no haya cigarros en otras categorías ni en los premios del rascadito.
> El catálogo web (`/catalogo.html`) sigue igual, con todo.

---

## 1. Supabase (una vez)

Corre `otc_app_clientes.sql` en el SQL Editor. Crea `otc_app_codigos`, `otc_app_tokens`, `otc_app_bajas`, `otc_app_avisos`.

**¿Otra cuenta de Supabase para no exceder?** Puedes correr ese SQL en un **proyecto nuevo** y poner en Vercel
`OTC_APP_SUPABASE_URL` y `OTC_APP_SUPABASE_KEY` (service role de ese proyecto). Si no las pones, usa el principal.
Clientes, catálogo y pedidos se quedan en el principal porque SMART-TRACK los usa.
Para ahorrar egress, el catálogo de la app se cachea 5 min en Vercel y las fotos se guardan en el celular.

## 2. Vercel → Environment Variables

| Variable | Valor |
|---|---|
| `OTC_PLANTILLA_CODIGO` | nombre de la plantilla de autenticación (paso 3), por defecto `codigo_acceso` |
| `OTC_APP_EXCLUIR` | categorías que no salen en la app, por defecto `Cigarros` (separadas por coma) |
| `OTC_APP_DEMO` | cuenta de prueba para el revisor de Google, ej. `99999:246810` (código de cliente:código fijo). No manda WhatsApp |
| `OTC_APP_SUPABASE_URL` / `OTC_APP_SUPABASE_KEY` | opcional, 2º proyecto de Supabase |

`FIREBASE_SERVICE_ACCOUNT` y `WHATSAPP_TOKEN` ya existen. Para `OTC_APP_DEMO` da de alta en `clientes_otc` un cliente de
prueba con ese código y un teléfono tuyo.

## 3. Meta (WhatsApp Manager) → plantilla de autenticación

Crear plantilla **categoría Autenticación**, nombre `codigo_acceso`, idioma **Español (MEX)**, botón **Copiar código**.
Meta pone el texto fijo ("*123456* es tu código de verificación"). Tarda minutos en aprobarse.

## 4. Firebase

En el MISMO proyecto de Firebase de SMART-TRACK: Agregar app → Android → paquete `mx.jmd.marjuspedidos`.
Descarga `google-services.json` y pégalo completo en el Secret de GitHub `CLIENTES_GOOGLE_SERVICES_JSON`.

## 5. GitHub → Settings → Secrets and variables → Actions

`CLIENTES_GOOGLE_SERVICES_JSON`, `CLIENTES_KEYSTORE_B64`, `CLIENTES_KEYSTORE_PASSWORD` (los dos últimos vienen en
`llave-marjus-pedidos.zip`; guarda ese zip en un lugar seguro).

Luego Actions → **App clientes (Play Store)** → Run workflow. Salen `MarjusPedidos.aab` (para Play) y `MarjusPedidos.apk` (para probar).

## 6. Play Console (cuenta personal nueva)

1. Crear cuenta en play.google.com/console ($25 USD, verificación de identidad).
2. Crear app → "Marjus Pedidos" · App · Gratis.
3. **Ficha:** ícono `play-store/icono-512.png`, gráfico `play-store/grafico-1024x500.png`, 2+ capturas del celular.
4. **Contenido de la app:**
   - Política de privacidad: `https://smart-track-orpin.vercel.app/privacidad-clientes.html` (llena los datos entre [corchetes] antes)
   - Eliminación de cuenta: dentro de la app (Cuenta → Eliminar mi cuenta) y la liga `…/privacidad-clientes.html#eliminar`
   - Acceso a la app: "Se requiere acceso" → código de cliente y código de `OTC_APP_DEMO`
   - Anuncios: No · Público objetivo: 18+ · Clasificación de contenido: cuestionario (tienda / compras)
   - **Seguridad de los datos:** recopila *Teléfono* y *Nombre* (gestión de la cuenta), *Historial de compras* (funcionalidad),
     *ID del dispositivo* (notificaciones). Cifrado en tránsito: Sí. Se pueden eliminar: Sí. No se comparten con terceros.
5. **Prueba cerrada (obligatoria en cuenta personal nueva):** sube el `.aab`, agrega **15 o más** correos de Gmail
   (vendedores, staff, clientes de confianza), que se unan desde la liga y la dejen instalada **14 días seguidos**.
   Si alguno se sale, el conteo puede reiniciarse, por eso más de 12.
6. Después de 14 días: **Solicitar acceso a producción** → contestar el cuestionario → Google revisa (días).

## Avisos (notificaciones)

- **Promoción:** SMART-TRACK → Pedidos OTC → Catálogo → "📲 Aviso a la app de clientes" (todas las rutas o una).
- **Estado del pedido:** al marcar un pedido como *Entregado* o *Cancelado* en SMART-TRACK le llega solo al cliente.
- Llevan `sound: default` para que suenen también en Android 7 (sin canales).

## Probar en la computadora

```
cd clientes-app
npm install
npm run dev
```
