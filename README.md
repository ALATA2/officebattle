# Office Battle 🧻📎☕

Videogioco multiplayer online in **2D pixel art** (visuale dall'alto, pensato prima di tutto per smartphone in verticale) in cui da **2 a 8 colleghi** divisi in due squadre si sfidano a colpi di palle di carta, elastici rimbalzanti, cucitrici e caffè bollente!

Progettato per:
- Giocare subito via **browser HTTPS** (smartphone e PC) condividendo un link o un codice stanza.
- Essere impacchettato come **app nativa Android con Capacitor** (progetto nativo `android/` già generato e pronto per Android Studio).

---

## Caratteristiche principali

- **Partite private 2–8 giocatori (2 squadre: Blu vs Arancio)** senza account obbligatorio: basta scegliere un nickname.
- **Stanze con codice e link condivisibile** (`?room=XXXXX`) + **riconnessione automatica** con recupero dello stato aggiornato in caso di ricarica o disconnessione.
- **Turni simultanei brevi (12 secondi)**: tocca la mappa per muoverti, trascina per mirare con anteprima della traiettoria (vento + rimbalzi), premi **«LANCIA!»**.
- **Arena ufficio interattiva**: scrivanie e divisori come copertura, sala riunioni, stampante, sedie/piante/pile di fogli che si spostano e si rovesciano se colpiti, e **climatizzatore** con vento sempre visibile.
- **4 oggetti comici**:
  - 🧻 **Palla di carta** (illimitata, sente di più il vento)
  - ➰ **Elastico** (illimitato, rimbalza fino a 2 volte con **bonus rimbalzo**)
  - 📎 **Cucitrice pesante** (2 colpi, danno alto, spinge lontano sedie e piante)
  - ☕ **Caffè bollente** (2 colpi, lascia una pozza scivolosa per 2 turni)
- **Nessuna eliminazione permanente**: chi arriva a 0 energia rientra automaticamente al turno successivo.
- **3 meccaniche distintive**:
  1. **👔 Passa il Capo**: avviso anticipato e corridoio evidenziato; premi **«Fingi di lavorare»** o nasconditi dietro una copertura. Chi lancia nel campo visivo del Capo viene **SGAMATO (-15 pt)**. Chi è inattivo non viene punito.
  2. **🚽 Il Telefono in Toilette**: sacrifica il turno per rifugiarti in WC e aprire lo smartphone *interno al gioco* (messaggi privati max 80 caratteri, max 2 per visita, pulsante per silenziare le notifiche).
  3. **☕ Patti alla Macchina del Caffè**: due giocatori vicini alla macchina possono proporre e accettare una tregua di 1 turno (non possono colpirsi a vicenda, +18% movimento, +5 pt bonus morale).

---

## Struttura del progetto

```text
OFFICE-MAYEM/
├── shared/          # Tipi TypeScript, mappa arena, fisica/collisioni condivise
├── server/          # Server autoritativo Node.js + Express + Socket.IO
├── client/          # Client web HTML/CSS/TypeScript + Canvas 2D (Vite)
├── android/         # Progetto Android nativo generato con Capacitor
├── capacitor.config.ts
├── render.yaml      # Blueprint per deploy immediato su Render (HTTPS + WebSocket)
└── package.json     # Workspace npm unico
```

---

## Avvio in locale (sviluppo)

Requisiti: **Node.js 20+** e **npm 10+**.

1. Installa le dipendenze dalla cartella principale:
   ```bash
   npm install
   ```
2. Compila il pacchetto condiviso e avvia server + client in modalità sviluppo:
   ```bash
   npm run build --workspace=shared
   npm run dev
   ```
   - Server autoritativo Socket.IO: `http://localhost:3001`
   - Client web (con proxy automatico verso il server): `http://localhost:5173`
3. Apri **due finestre/schede del browser** (o un telefono sulla stessa rete Wi-Fi) su `http://localhost:5173`, crea una stanza in una scheda ed entra con il codice/link nell'altra!

---

## Compilazione e avvio in produzione (server unico)

Il server Node.js serve automaticamente anche il client compilato (`client/dist`), quindi puoi avviare tutto su un'unica porta:

```bash
npm run build
npm run start
```

Poi apri `http://localhost:3001`.

---

## Variabili d'ambiente

- **Server** (`server/.env`, vedi `server/.env.example`):
  - `PORT`: porta di ascolto (default `3001`).
  - `CORS_ORIGIN`: origini consentite separate da virgola (es. `https://tuo-sito.vercel.app,https://localhost`, oppure `*`).
- **Client** (`client/.env`, vedi `client/.env.example`):
  - `VITE_SERVER_URL`: URL HTTPS del server Socket.IO online (es. `https://office-mayhem.onrender.com`). Lascia vuoto se client e server girano sullo stesso dominio.

---

## Pubblicazione online (HTTPS + WebSocket persistenti)

### Opzione A — Soluzione più semplice (tutto su Render, gratis/economico)
1. Carica questo repository su GitHub.
2. Vai su [Render.com](https://render.com) → **New → Blueprint** (oppure **Web Service**).
3. Render riconosce automaticamente `render.yaml`:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm run start`
4. Al termine riceverai un URL HTTPS pubblico (es. `https://office-mayhem.onrender.com`) con supporto nativo a WebSocket/Socket.IO. Condividi il link con i tuoi colleghi!

### Opzione B — Server su Railway / Fly.io + Client su Vercel / Netlify
1. Distribuisci la cartella root su Railway/Fly.io eseguendo `npm run build --workspace=shared && npm run build --workspace=server` e avviando `npm run start --workspace=server`.
2. Imposta `VITE_SERVER_URL=https://<tuo-server>` su Vercel/Netlify per compilare `client/` (`npm run build --workspace=client`, directory output `client/dist`).
3. Imposta `CORS_ORIGIN=https://<tuo-client>,https://localhost` sul server.

---

## Creare e testare l'app Android (Capacitor)

Il progetto nativo Android è già presente nella cartella `android/`.

1. Imposta l'URL del tuo server online in `client/.env`:
   ```env
   VITE_SERVER_URL=https://tuo-server-online.onrender.com
   ```
2. Compila il client e sincronizzalo nel progetto Android:
   ```bash
   npm run cap:sync
   ```
3. Apri il progetto in **Android Studio** (su un PC con Android Studio e JDK 17/21 installati):
   ```bash
   npm run cap:open
   ```
4. In Android Studio:
   - Attendi il completamento del **Gradle Sync**.
   - Per provare su smartphone collegato via USB (con Debug USB attivo) o emulatore: premi **Run ▶**.
   - Per generare l'APK da installare o condividere: menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   - In alternativa da terminale (con JDK e Android SDK configurati):
     ```bash
     cd android
     .\gradlew.bat assembleDebug
     ```
     L'APK verrà creato in `android/app/build/outputs/apk/debug/app-debug.apk`.
