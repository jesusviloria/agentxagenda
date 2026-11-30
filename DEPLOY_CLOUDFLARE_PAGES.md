# Guía de despliegue en Cloudflare Pages + Supabase (Agenda AGENTX)

> **Nombre de proyecto Pages propuesto:** `agenda-agentx`
> **URL estable resultante:** `https://agenda-agentx.pages.dev` *(o un dominio propio conectado en Cloudflare Pages, por ejemplo `https://agenda.tu-dominio.com`)*.

---

## Paso 0 — Respaldar tus datos actuales antes de migrar de origen

1. Abre tu PWA actual en el iPhone (la del Quick Tunnel) y ve a **Ajustes → Copia de seguridad local**.
2. Toca **Exportar copia de seguridad** y guarda el archivo `agenda-agentx-backup-YYYY-MM-DD.json` en Archivos / iCloud Drive.
   - Incluye: tareas, eventos, calendarios y colores, Inbox, tema, preferencias y cola local de recordatorios (sin tokens ni secretos).

---

## Paso 1 — Crear el proyecto en Cloudflare Pages (sin desplegar todavía)

### Opción A — Desde el Dashboard de Cloudflare (más sencilla)
1. Inicia sesión en [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages**.
2. Si subes el build manualmente (**Direct Upload**) o conectas Git:
   - **Project name:** `agenda-agentx`
   - **Root directory (si usas Git):** `app`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. En **Settings → Environment variables (Production)** agrega las 4 variables públicas (sin secretos):
   - `VITE_APP_STABLE_URL` = `https://agenda-agentx.pages.dev` *(o tu dominio final sin barra `/` al final)*
   - `VITE_SUPABASE_URL` = URL de tu proyecto aislado de Supabase
   - `VITE_SUPABASE_ANON_KEY` = Anon key pública de ese proyecto
   - `VITE_VAPID_PUBLIC_KEY` = Clave pública VAPID en Base64URL

### Opción B — Desde tu terminal con Wrangler CLI (despliegue directo de `dist/`)
1. Autentícate en Cloudflare cuando estés listo:
   ```bash
   npx wrangler login
   ```
2. Crea el proyecto Pages una sola vez:
   ```bash
   npx wrangler pages project create agenda-agentx --production-branch=main
   ```
3. Genera el build con tus variables públicas de producción (`app/.env.production`, ignorado por Git) y despliega `dist/`:
   ```bash
   cd /Users/jesusviloria/Downloads/AgendaAGENTX/app
   npm run build
   npx wrangler pages deploy dist --project-name=agenda-agentx
   ```

---

## Paso 2 — Verificar la configuración estática de `dist/`

El build de `npm run build` ya incluye automáticamente en `app/dist/`:
- `index.html` y `assets/*.js` / `assets/*.css` con rutas absolutas desde `/` (sin dependencias de `localhost`).
- `_redirects` (`/* /index.html 200`) para rutas SPA y enlaces profundos de notificaciones (`/?open=event&id=...`).
- `_headers` con `Cache-Control: no-cache, no-store, must-revalidate` para `/sw.js`, `no-cache` para `/index.html` y `/manifest.webmanifest`, y caché inmutable de 1 año para `/assets/*`.
- `sw.js` en la raíz con estrategia offline `Cache-First` + soporte `push` y `notificationclick`.
- `manifest.webmanifest` e iconos PNG/SVG en `/icons/`.

---

## Paso 3 — Configurar el proyecto aislado de Supabase

1. **Authentication → URL Configuration:**
   - **Site URL:** `https://agenda-agentx.pages.dev` *(debe coincidir exactamente con `VITE_APP_STABLE_URL`)*.
   - **Redirect URLs:** agrega `https://agenda-agentx.pages.dev` y `https://agenda-agentx.pages.dev/*`.
2. **Base de datos:** aplica la migración `supabase/migrations/20261130000001_agenda_agentx_push.sql`.
3. **Secrets (Supabase Edge Function Secrets — nunca en el frontend):**
   ```bash
   supabase secrets set \
     ALLOWED_APP_ORIGIN="https://agenda-agentx.pages.dev" \
     VAPID_PUBLIC_KEY="<tu-clave-publica-vapid>" \
     VAPID_PRIVATE_KEY="<tu-clave-privada-vapid>" \
     VAPID_SUBJECT="mailto:tu-correo@ejemplo.com" \
     CRON_SECRET="<secreto-aleatorio-largo>"
   ```
4. **Edge Functions:** despliega `push-subscriptions`, `reminders-sync` y `send-due-reminders` (las 3 validan `ALLOWED_APP_ORIGIN` estrictamente sin comodines `*`).
5. **Cron:** guarda `AGENDA_SUPABASE_URL` y `AGENDA_CRON_SECRET` en Supabase Vault y activa el bloque `cron.schedule` al final de la migración SQL.

---

## Paso 4 — Instalar en iPhone y restaurar tus datos

1. Abre `https://agenda-agentx.pages.dev` en Safari del iPhone.
2. Toca **Compartir → Agregar a inicio** para instalar la PWA definitiva.
3. Ábrela desde el nuevo icono, ve a **Ajustes → Copia de seguridad local** → **Importar copia de seguridad** y selecciona tu archivo `.json`.
4. Una vez confirmada la restauración y tu sesión de Supabase activa, toca **Activar notificaciones** y luego **Enviar notificación de prueba**.
