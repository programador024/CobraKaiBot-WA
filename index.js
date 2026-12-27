import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  Browsers,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";

import qrcode from "qrcode-terminal";
import pino from "pino";
import Database from "better-sqlite3";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import ct from "countries-and-timezones";
import readline from "readline";

// IMPORTACIÓN PARA YT-DLP-EXEC
import ytdlpModule from "yt-dlp-exec";
const { exec: ytdlpExec } = ytdlpModule;

import yts from "yt-search";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import https from "https";
import axios from "axios";

import { exec } from "child_process";

const REMOTE_PACKAGE_URL = "https://raw.githubusercontent.com/programador024/CobraKaiBot-WA/main/package.json";

async function verificarYActualizarBot(sock = null) {
  try {
    const localPkg = JSON.parse(fs.readFileSync("./package.json", "utf-8"));
    const res = await fetch(`${REMOTE_PACKAGE_URL}?t=${Date.now()}`);
    if (!res.ok) return;
    const remotePkg = await res.json();

    if (localPkg.version !== remotePkg.version) {
      // Aviso en la terminal (Termux / PowerShell 7 / Ubuntu)
      console.log(`\n\x1b[33m======================================================\x1b[0m`);
      console.log(`\x1b[32m[ACTUALIZACIÓN DISPONIBLE] v${localPkg.version} ➔ v${remotePkg.version}\x1b[0m`);
      console.log(`\x1b[36m[INFO] Descargando mejoras automáticamente desde GitHub...\x1b[0m`);
      console.log(`\x1b[33m======================================================\x1b[0m\n`);

      // Aviso al chat privado del dueño del bot (el número vinculado)
      const ownerJid = sock && sock.user ? getBotJid(sock) : null;
      if (ownerJid) {
        await sock.sendMessage(ownerJid, {
          text:
            `🚀 *¡NUEVA ACTUALIZACIÓN DETECTADA!* 🚀\n\n` +
            `📦 *Versión instalada:* v${localPkg.version}\n` +
            `✨ *Nueva versión:* v${remotePkg.version}\n\n` +
            `⏳ _Descargando e instalando los cambios automáticamente, por favor espera..._`,
          contextInfo: Marca_SikaOfc,
        });
      }

      // Descargar cambios e instalar nuevas dependencias
      exec("git pull && npm install --legacy-peer-deps --allow-git=all", async (error, stdout) => {
        if (error) {
          console.error(`\x1b[31m[ERROR UPDATE] ${error.message}\x1b[0m`);
          if (ownerJid) {
            await sock.sendMessage(ownerJid, {
              text: `❌ *Error al actualizar automáticamente:*\n${error.message}\n\n_Ejecuta manualmente en tu consola:_ \`git pull\``,
            });
          }
          return;
        }

        console.log(`\x1b[32m[UPDATE COMPLETADO]\n${stdout}\x1b[0m`);
        console.log(`\x1b[33m[INFO] Reiniciando el bot para aplicar v${remotePkg.version}...\x1b[0m`);

        if (ownerJid) {
          await sock.sendMessage(ownerJid, {
            text:
              `✅ *¡BOT ACTUALIZADO A v${remotePkg.version}!*\n\n` +
              `🔄 _Reiniciando el sistema para cargar las nuevas funciones..._`,
            contextInfo: Marca_SikaOfc,
          });
        }

        setTimeout(() => {
          process.exit(0);
        }, 2500);
      });
    }
  } catch (e) {
    console.error("[UPDATE] No se pudo verificar actualizaciones:", e.message);
  }
}


// Silenciar spam de errores de sesión
const originalStderrWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = function (chunk, encoding, fd) {
  const str = chunk ? chunk.toString() : "";
  if (
    str.includes("Bad MAC") ||
    str.includes("Failed to decrypt message") ||
    str.includes("Session error") ||
    str.includes("libsignal") ||
    str.includes("SessionCipher") ||
    str.includes("queue_job.js")
  ) {
    return true;
  }
  return originalStderrWrite(chunk, encoding, fd);
};

// Memoria temporal activas en chat/grupo
const tttPartidas = new Map();
// Memoria temporal para trivias
const triviasActivas = new Map();
// Memoria temporal para retos matemáticos
const mathActivos = new Map();
// Responder bot
const cooldownChatAuto = new Map();

// guardar warns
const WARN_FILE = "./warns.json";
// Registro de tiempo de actividad del bot
const startTimeBot = Date.now();

// Cargar credenciales globales
import "./config.js";

import { FiltroAntiinsultoMsj } from "./lib/antiinsulto.js";
import { text } from "stream/consumers";

// Conectar a la base de datos SQLite
const db = new Database("database.sqlite");

// Crear tabla de registro usuarios
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    jid TEXT PRIMARY KEY,
    numero TEXT,
    nombre_completo TEXT,
    pais TEXT,
    rol TEXT DEFAULT 'Karateca',
    fecha_nacimiento TEXT,
    foto TEXT,
    fecha_registro TEXT
  )
`);
// Crear tabla para bienvenida/despedida por grupo
db.exec(`
  CREATE TABLE IF NOT EXISTS grupos_config (
    jid TEXT PRIMARY KEY,
    bienvenida INTEGER DEFAULT 0,
    despedida INTEGER DEFAULT 0,
    antilink INTEGER DEFAULT 0,
    antiinsultos INTEGER DEFAULT 0,
    chat_auto INTEGER DEFAULT 0
  )
`);
// Crear tabla para bloqueos en chat privado de antiinsultos
db.exec(`
  CREATE TABLE IF NOT EXISTS bloqueos_privados (
    jid TEXT PRIMARY KEY
  )
`);
// Crear tabla para estadísticas o juegos
db.exec(`
  CREATE TABLE IF NOT EXISTS juegos_stats (
    jid TEXT PRIMARY KEY,
    usuario_id TEXT,
    nombre TEXT,
    puntos INTEGER DEFAULT 0,
    victorias INTEGER DEFAULT 0,
    dojo TEXT DEFAULT 'Ninguno'
  )
`);

// Tabla para límite diario de comandos con APIs/descargas por usuario
db.exec(`
  CREATE TABLE IF NOT EXISTS uso_diario_comandos (
    jid TEXT NOT NULL,
    fecha TEXT NOT NULL,
    cantidad INTEGER DEFAULT 0,
    PRIMARY KEY (jid, fecha)
  )
`);

// Tabla para controlar el regalo navideño diario
db.exec(`
  CREATE TABLE IF NOT EXISTS navidad_reclamos (
    jid TEXT NOT NULL,
    fecha TEXT NOT NULL,
    PRIMARY KEY (jid, fecha)
  )
`);


// Ajustar el limite máximo diario por usuario
const LIMITE_DIARIO_APIS = 15; 
const comandosConLimiteDiario = ["/img", "/play", "/ytmp4", "/search"];

function verificarYConsumirLimiteDiario(jid, limite = LIMITE_DIARIO_APIS) {
  const hoy = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const fila = db
    .prepare("SELECT cantidad FROM uso_diario_comandos WHERE jid = ? AND fecha = ?")
    .get(jid, hoy);

  const usadoHoy = fila ? fila.cantidad : 0;
  if (usadoHoy >= limite) {
    return { permitido: false, usado: usadoHoy, limite };
  }

  db.prepare(`
    INSERT INTO uso_diario_comandos (jid, fecha, cantidad)
    VALUES (?, ?, 1)
    ON CONFLICT(jid, fecha) DO UPDATE SET cantidad = cantidad + 1
  `).run(jid, hoy);

  return { permitido: true, usado: usadoHoy + 1, limite };
}

// MAPEO DE PREFIJOS TELEFÓNICOS INTERNACIONALES
const COUNTRY_PREFIX_MAP = [
  // Prefijos de 3 dígitos
  { prefix: "211", country: "SS", timeZone: "Africa/Juba" },
  { prefix: "212", country: "MA", timeZone: "Africa/Casablanca" },
  { prefix: "213", country: "DZ", timeZone: "Africa/Algiers" },
  { prefix: "216", country: "TN", timeZone: "Africa/Tunis" },
  { prefix: "218", country: "LY", timeZone: "Africa/Tripoli" },
  { prefix: "220", country: "GM", timeZone: "Africa/Banjul" },
  { prefix: "221", country: "SN", timeZone: "Africa/Dakar" },
  { prefix: "222", country: "MR", timeZone: "Africa/Nouakchott" },
  { prefix: "223", country: "ML", timeZone: "Africa/Bamako" },
  { prefix: "224", country: "GN", timeZone: "Africa/Conakry" },
  { prefix: "225", country: "CI", timeZone: "Africa/Abidjan" },
  { prefix: "226", country: "BF", timeZone: "Africa/Ouagadougou" },
  { prefix: "227", country: "NE", timeZone: "Africa/Niamey" },
  { prefix: "228", country: "TG", timeZone: "Africa/Lome" },
  { prefix: "229", country: "BJ", timeZone: "Africa/Porto-Novo" },
  { prefix: "230", country: "MU", timeZone: "Indian/Mauritius" },
  { prefix: "231", country: "LR", timeZone: "Africa/Monrovia" },
  { prefix: "232", country: "SL", timeZone: "Africa/Freetown" },
  { prefix: "233", country: "GH", timeZone: "Africa/Accra" },
  { prefix: "234", country: "NG", timeZone: "Africa/Lagos" },
  { prefix: "235", country: "TD", timeZone: "Africa/Ndjamena" },
  { prefix: "236", country: "CF", timeZone: "Africa/Bangui" },
  { prefix: "237", country: "CM", timeZone: "Africa/Douala" },
  { prefix: "238", country: "CV", timeZone: "Atlantic/Cape_Verde" },
  { prefix: "239", country: "ST", timeZone: "Africa/Sao_Tome" },
  { prefix: "240", country: "GQ", timeZone: "Africa/Malabo" },
  { prefix: "241", country: "GA", timeZone: "Africa/Libreville" },
  { prefix: "242", country: "CG", timeZone: "Africa/Brazzaville" },
  { prefix: "243", country: "CD", timeZone: "Africa/Kinshasa" },
  { prefix: "244", country: "AO", timeZone: "Africa/Luanda" },
  { prefix: "245", country: "GW", timeZone: "Africa/Bissau" },
  { prefix: "246", country: "IO", timeZone: "Indian/Chagos" },
  { prefix: "248", country: "SC", timeZone: "Indian/Mahe" },
  { prefix: "249", country: "SD", timeZone: "Africa/Khartoum" },
  { prefix: "250", country: "RW", timeZone: "Africa/Kigali" },
  { prefix: "251", country: "ET", timeZone: "Africa/Addis_Ababa" },
  { prefix: "252", country: "SO", timeZone: "Africa/Mogadishu" },
  { prefix: "253", country: "DJ", timeZone: "Africa/Djibouti" },
  { prefix: "254", country: "KE", timeZone: "Africa/Nairobi" },
  { prefix: "255", country: "TZ", timeZone: "Africa/Dar_es_Salaam" },
  { prefix: "256", country: "UG", timeZone: "Africa/Kampala" },
  { prefix: "257", country: "BI", timeZone: "Africa/Bujumbura" },
  { prefix: "258", country: "MZ", timeZone: "Africa/Maputo" },
  { prefix: "260", country: "ZM", timeZone: "Africa/Lusaka" },
  { prefix: "261", country: "MG", timeZone: "Indian/Antananarivo" },
  { prefix: "262", country: "RE", timeZone: "Indian/Reunion" },
  { prefix: "263", country: "ZW", timeZone: "Africa/Harare" },
  { prefix: "264", country: "NA", timeZone: "Africa/Windhoek" },
  { prefix: "265", country: "MW", timeZone: "Africa/Blantyre" },
  { prefix: "266", country: "LS", timeZone: "Africa/Maseru" },
  { prefix: "267", country: "BW", timeZone: "Africa/Gaborone" },
  { prefix: "268", country: "SZ", timeZone: "Africa/Mbabane" },
  { prefix: "269", country: "KM", timeZone: "Indian/Comoro" },
  { prefix: "290", country: "SH", timeZone: "Atlantic/St_Helena" },
  { prefix: "291", country: "ER", timeZone: "Africa/Asmara" },
  { prefix: "297", country: "AW", timeZone: "America/Aruba" },
  { prefix: "298", country: "FO", timeZone: "Atlantic/Faroe" },
  { prefix: "299", country: "GL", timeZone: "America/Nuuk" },
  { prefix: "350", country: "GI", timeZone: "Europe/Gibraltar" },
  { prefix: "351", country: "PT", timeZone: "Europe/Lisbon" },
  { prefix: "352", country: "LU", timeZone: "Europe/Luxembourg" },
  { prefix: "353", country: "IE", timeZone: "Europe/Dublin" },
  { prefix: "354", country: "IS", timeZone: "Atlantic/Reykjavik" },
  { prefix: "355", country: "AL", timeZone: "Europe/Tirane" },
  { prefix: "356", country: "MT", timeZone: "Europe/Malta" },
  { prefix: "357", country: "CY", timeZone: "Asia/Nicosia" },
  { prefix: "358", country: "FI", timeZone: "Europe/Helsinki" },
  { prefix: "359", country: "BG", timeZone: "Europe/Sofia" },
  { prefix: "370", country: "LT", timeZone: "Europe/Vilnius" },
  { prefix: "371", country: "LV", timeZone: "Europe/Riga" },
  { prefix: "372", country: "EE", timeZone: "Europe/Tallinn" },
  { prefix: "373", country: "MD", timeZone: "Europe/Chisinau" },
  { prefix: "374", country: "AM", timeZone: "Asia/Yerevan" },
  { prefix: "375", country: "BY", timeZone: "Europe/Minsk" },
  { prefix: "376", country: "AD", timeZone: "Europe/Andorra" },
  { prefix: "377", country: "MC", timeZone: "Europe/Monaco" },
  { prefix: "378", country: "SM", timeZone: "Europe/San_Marino" },
  { prefix: "380", country: "UA", timeZone: "Europe/Kyiv" },
  { prefix: "381", country: "RS", timeZone: "Europe/Belgrade" },
  { prefix: "382", country: "ME", timeZone: "Europe/Podgorica" },
  { prefix: "383", country: "XK", timeZone: "Europe/Belgrade" },
  { prefix: "385", country: "HR", timeZone: "Europe/Zagreb" },
  { prefix: "386", country: "SI", timeZone: "Europe/Ljubljana" },
  { prefix: "387", country: "BA", timeZone: "Europe/Sarajevo" },
  { prefix: "389", country: "MK", timeZone: "Europe/Skopje" },
  { prefix: "420", country: "CZ", timeZone: "Europe/Prague" },
  { prefix: "421", country: "SK", timeZone: "Europe/Bratislava" },
  { prefix: "423", country: "LI", timeZone: "Europe/Vaduz" },
  { prefix: "500", country: "FK", timeZone: "Atlantic/Stanley" },
  { prefix: "501", country: "BZ", timeZone: "America/Belize" },
  { prefix: "502", country: "GT", timeZone: "America/Guatemala" },
  { prefix: "503", country: "SV", timeZone: "America/El_Salvador" },
  { prefix: "504", country: "HN", timeZone: "America/Tegucigalpa" },
  { prefix: "505", country: "NI", timeZone: "America/Managua" },
  { prefix: "506", country: "CR", timeZone: "America/Costa_Rica" },
  { prefix: "507", country: "PA", timeZone: "America/Panama" },
  { prefix: "508", country: "PM", timeZone: "America/Miquelon" },
  { prefix: "509", country: "HT", timeZone: "America/Port-au-Prince" },
  { prefix: "590", country: "GP", timeZone: "America/Guadeloupe" },
  { prefix: "591", country: "BO", timeZone: "America/La_Paz" },
  { prefix: "592", country: "GY", timeZone: "America/Guyana" },
  { prefix: "593", country: "EC", timeZone: "America/Guayaquil" },
  { prefix: "594", country: "GF", timeZone: "America/Cayenne" },
  { prefix: "595", country: "PY", timeZone: "America/Asuncion" },
  { prefix: "596", country: "MQ", timeZone: "America/Martinique" },
  { prefix: "597", country: "SR", timeZone: "America/Paramaribo" },
  { prefix: "598", country: "UY", timeZone: "America/Montevideo" },
  { prefix: "599", country: "CW", timeZone: "America/Curacao" },
  { prefix: "670", country: "TL", timeZone: "Asia/Dili" },
  { prefix: "672", country: "NF", timeZone: "Pacific/Norfolk" },
  { prefix: "673", country: "BN", timeZone: "Asia/Brunei" },
  { prefix: "674", country: "NR", timeZone: "Pacific/Nauru" },
  { prefix: "675", country: "PG", timeZone: "Pacific/Port_Moresby" },
  { prefix: "676", country: "TO", timeZone: "Pacific/Tongatapu" },
  { prefix: "677", country: "SB", timeZone: "Pacific/Guadalcanal" },
  { prefix: "678", country: "VU", timeZone: "Pacific/Efate" },
  { prefix: "679", country: "FJ", timeZone: "Pacific/Fiji" },
  { prefix: "680", country: "PW", timeZone: "Pacific/Palau" },
  { prefix: "681", country: "WF", timeZone: "Pacific/Wallis" },
  { prefix: "682", country: "CK", timeZone: "Pacific/Rarotonga" },
  { prefix: "683", country: "NU", timeZone: "Pacific/Niue" },
  { prefix: "685", country: "WS", timeZone: "Pacific/Apia" },
  { prefix: "686", country: "KI", timeZone: "Pacific/Tarawa" },
  { prefix: "687", country: "NC", timeZone: "Pacific/Noumea" },
  { prefix: "688", country: "TV", timeZone: "Pacific/Funafuti" },
  { prefix: "689", country: "PF", timeZone: "Pacific/Tahiti" },
  { prefix: "690", country: "TK", timeZone: "Fakaofo" },
  { prefix: "691", country: "FM", timeZone: "Pacific/Chuuk" },
  { prefix: "692", country: "MH", timeZone: "Pacific/Majuro" },
  { prefix: "850", country: "KP", timeZone: "Asia/Pyongyang" },
  { prefix: "852", country: "HK", timeZone: "Asia/Hong_Kong" },
  { prefix: "853", country: "MO", timeZone: "Asia/Macau" },
  { prefix: "855", country: "KH", timeZone: "Asia/Phnom_Penh" },
  { prefix: "856", country: "LA", timeZone: "Asia/Vientiane" },
  { prefix: "880", country: "BD", timeZone: "Asia/Dhaka" },
  { prefix: "886", country: "TW", timeZone: "Asia/Taipei" },
  { prefix: "960", country: "MV", timeZone: "Indian/Maldives" },
  { prefix: "961", country: "LB", timeZone: "Asia/Beirut" },
  { prefix: "962", country: "JO", timeZone: "Asia/Amman" },
  { prefix: "963", country: "SY", timeZone: "Asia/Damascus" },
  { prefix: "964", country: "IQ", timeZone: "Asia/Baghdad" },
  { prefix: "965", country: "KW", timeZone: "Asia/Kuwait" },
  { prefix: "966", country: "SA", timeZone: "Asia/Riyadh" },
  { prefix: "967", country: "YE", timeZone: "Asia/Aden" },
  { prefix: "968", country: "OM", timeZone: "Asia/Muscat" },
  { prefix: "970", country: "PS", timeZone: "Asia/Gaza" },
  { prefix: "971", country: "AE", timeZone: "Asia/Dubai" },
  { prefix: "972", country: "IL", timeZone: "Asia/Jerusalem" },
  { prefix: "973", country: "BH", timeZone: "Asia/Bahrain" },
  { prefix: "974", country: "QA", timeZone: "Asia/Qatar" },
  { prefix: "975", country: "BT", timeZone: "Asia/Thimphu" },
  { prefix: "976", country: "MN", timeZone: "Asia/Ulaanbaatar" },
  { prefix: "977", country: "NP", timeZone: "Asia/Kathmandu" },
  { prefix: "992", country: "TJ", timeZone: "Asia/Dushanbe" },
  { prefix: "993", country: "TM", timeZone: "Asia/Ashgabat" },
  { prefix: "994", country: "AZ", timeZone: "Asia/Baku" },
  { prefix: "995", country: "GE", timeZone: "Asia/Tbilisi" },
  { prefix: "996", country: "KG", timeZone: "Asia/Bishkek" },
  { prefix: "998", country: "UZ", timeZone: "Asia/Tashkent" },
  // Prefijos de 2 dígitos
  { prefix: "20", country: "EG", timeZone: "Africa/Cairo" },
  { prefix: "27", country: "ZA", timeZone: "Africa/Johannesburg" },
  { prefix: "30", country: "GR", timeZone: "Europe/Athens" },
  { prefix: "31", country: "NL", timeZone: "Europe/Amsterdam" },
  { prefix: "32", country: "BE", timeZone: "Europe/Brussels" },
  { prefix: "33", country: "FR", timeZone: "Europe/Paris" },
  { prefix: "34", country: "ES", timeZone: "Europe/Madrid" },
  { prefix: "36", country: "HU", timeZone: "Europe/Budapest" },
  { prefix: "39", country: "IT", timeZone: "Europe/Rome" },
  { prefix: "40", country: "RO", timeZone: "Europe/Bucharest" },
  { prefix: "41", country: "CH", timeZone: "Europe/Zurich" },
  { prefix: "43", country: "AT", timeZone: "Europe/Vienna" },
  { prefix: "44", country: "GB", timeZone: "Europe/London" },
  { prefix: "45", country: "DK", timeZone: "Europe/Copenhagen" },
  { prefix: "46", country: "SE", timeZone: "Europe/Stockholm" },
  { prefix: "47", country: "NO", timeZone: "Europe/Oslo" },
  { prefix: "48", country: "PL", timeZone: "Europe/Warsaw" },
  { prefix: "49", country: "DE", timeZone: "Europe/Berlin" },
  { prefix: "51", country: "PE", timeZone: "America/Lima" },
  { prefix: "52", country: "MX", timeZone: "America/Mexico_City" },
  { prefix: "53", country: "CU", timeZone: "America/Havana" },
  { prefix: "54", country: "AR", timeZone: "America/Argentina/Buenos_Aires" },
  { prefix: "55", country: "BR", timeZone: "America/Sao_Paulo" },
  { prefix: "56", country: "CL", timeZone: "America/Santiago" },
  { prefix: "57", country: "CO", timeZone: "America/Bogota" },
  { prefix: "58", country: "VE", timeZone: "America/Caracas" },
  { prefix: "60", country: "MY", timeZone: "Asia/Kuala_Lumpur" },
  { prefix: "61", country: "AU", timeZone: "Australia/Sydney" },
  { prefix: "62", country: "ID", timeZone: "Asia/Jakarta" },
  { prefix: "63", country: "PH", timeZone: "Asia/Manila" },
  { prefix: "64", country: "NZ", timeZone: "Pacific/Auckland" },
  { prefix: "65", country: "SG", timeZone: "Asia/Singapore" },
  { prefix: "66", country: "TH", timeZone: "Asia/Bangkok" },
  { prefix: "81", country: "JP", timeZone: "Asia/Tokyo" },
  { prefix: "82", country: "KR", timeZone: "Asia/Seoul" },
  { prefix: "84", country: "VN", timeZone: "Asia/Ho_Chi_Minh" },
  { prefix: "86", country: "CN", timeZone: "Asia/Shanghai" },
  { prefix: "90", country: "TR", timeZone: "Europe/Istanbul" },
  { prefix: "91", country: "IN", timeZone: "Asia/Kolkata" },
  { prefix: "92", country: "PK", timeZone: "Asia/Karachi" },
  { prefix: "93", country: "AF", timeZone: "Asia/Kabul" },
  { prefix: "94", country: "LK", timeZone: "Asia/Colombo" },
  { prefix: "95", country: "MM", timeZone: "Asia/Yangon" },
  { prefix: "98", country: "IR", timeZone: "Asia/Tehran" },
  // Prefijos de 1 dígito 
  { prefix: "1", country: "US", timeZone: "America/New_York" },
  { prefix: "7", country: "RU", timeZone: "Europe/Moscow" },
];

// FUNCIONES HELPER GLOBALES

const question = (text) => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(text, (respuesta) => {
      rl.close();
      resolve(respuesta.trim());
    });
  });
};

function mostrarBannerConsole() {
  console.clear();
  const anchoTerminal = process.stdout.columns || 80;

  const bannerLineas = [
    "========================================================================",
    " ██████╗ ██████╗ ██████╗ ██████╗  █████╗ ██╗  ██╗ █████╗ ██╗",
    "██╔════╝██╔═══██╗██╔══██╗██╔══██╗██╔══██╗██║ ██╔╝██╔══██╗██║",
    "██║     ██║   ██║██████╔╝██████╔╝███████║█████═╝ ███████║██║",
    "██║     ██║   ██║██╔══██╗██╔══██╗██╔══██║██╔═██╗ ██╔══██║██║",
    "╚██████╗╚██████╔╝██████╔╝██║  ██║██║  ██║██║  ██╗██║  ██║██║",
    " ╚═════╝ ╚═════╝ ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝",
    "========================================================================",
    "                     COBRAKAI BOT V1 - BY SIKA OFC                    ",
    "========================================================================",
  ];

  bannerLineas.forEach((linea) => {
    const espacios = Math.max(
      0,
      Math.floor((anchoTerminal - linea.trim().length) / 2),
    );
    console.log("\x1b[36m%s\x1b[0m", " ".repeat(espacios) + linea.trim());
  });
  console.log("");
}

async function buscarImagen(query) {
  // 1. Unsplash (VIP)
  try {
    if (global.UNSPLASH_ACCESS_KEY) {
      const url = `https://api.unsplash.com/search/photos?page=1&per_page=15&query=${encodeURIComponent(query)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Client-ID ${global.UNSPLASH_ACCESS_KEY}` },
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.results?.length > 0) {
          const idx = Math.floor(Math.random() * Math.min(data.results.length, 5));
          return { url: data.results[idx].urls.regular, modo: "vip" };
        }
      }
    }
  } catch (e) {
    console.error("[IMG] Error en Unsplash:", e.message);
  }

  // 2. Google Custom Search (VIP)
  try {
    if (global.GOOGLE_CX && global.GOOGLE_API_KEY) {
      const googleImgUrl = `https://www.googleapis.com/customsearch/v1?q=${encodeURIComponent(query)}&cx=${global.GOOGLE_CX}&key=${global.GOOGLE_API_KEY}&searchType=image&num=5`;
      const resG = await fetch(googleImgUrl, { signal: AbortSignal.timeout(10000) });
      if (resG.ok) {
        const dataG = await resG.json();
        if (dataG.items?.length > 0) {
          const pick = dataG.items[Math.floor(Math.random() * dataG.items.length)];
          return { url: pick.link, modo: "vip" };
        }
      }
    }
  } catch (e) {
    console.error("[IMG] Error en Google Images:", e.message);
  }

  // 3. Pexels (VIP)
  try {
    if (global.PEXELS_API_KEY) {
      const resPexels = await fetch(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=10`,
        { headers: { Authorization: global.PEXELS_API_KEY }, signal: AbortSignal.timeout(10000) }
      );
      if (resPexels.ok) {
        const dataP = await resPexels.json();
        if (dataP.photos?.length > 0) {
          const pick = dataP.photos[Math.floor(Math.random() * dataP.photos.length)];
          const imgUrl = pick.src?.large || pick.src?.medium;
          if (imgUrl) return { url: imgUrl, modo: "vip" };
        }
      }
    }
  } catch (e) {
    console.error("[IMG] Error en Pexels:", e.message);
  }

  // 4. Pixabay (VIP)
  try {
    if (global.PIXABAY_API_KEY) {
      const resPix = await fetch(
        `https://pixabay.com/api/?key=${encodeURIComponent(global.PIXABAY_API_KEY)}&q=${encodeURIComponent(query)}&image_type=photo&per_page=10&safesearch=true`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (resPix.ok) {
        const dataPix = await resPix.json();
        if (dataPix.hits?.length > 0) {
          const pick = dataPix.hits[Math.floor(Math.random() * dataPix.hits.length)];
          const imgUrl = pick.largeImageURL || pick.webformatURL;
          if (imgUrl) return { url: imgUrl, modo: "vip" };
        }
      }
    }
  } catch (e) {
    console.error("[IMG] Error en Pixabay:", e.message);
  }

  // 5. Wikimedia Commons (Gratis sin API)
  try {
    const wikiImgUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=15&prop=imageinfo&iiprop=url&iiurlwidth=1024&format=json&origin=*`;

    const resWiki = await fetch(wikiImgUrl, {
      headers: {
        "User-Agent": "CobraKaiBot-WA/1.0 (https://github.com/programador024/CobraKaiBot-WA)",
      },
      signal: AbortSignal.timeout(10000),
    });

    if (resWiki.ok) {
      const dataWiki = await resWiki.json();
      const pages = dataWiki?.query?.pages ? Object.values(dataWiki.query.pages) : [];

      const urlsValidas = pages
        .map((p) => {
          const info = p.imageinfo?.[0];
          return info?.thumburl || info?.url;
        })
        .filter(
          (u) =>
            typeof u === "string" &&
            u.startsWith("http") &&
            /\.(jpe?g|png|webp)(\?.*)?$/i.test(u)
        );

      if (urlsValidas.length > 0) {
        const randomUrl = urlsValidas[Math.floor(Math.random() * urlsValidas.length)];
        return { url: randomUrl, modo: "gratis" };
      }
    }
  } catch (e) {
    console.error("[IMG] Error en Wikimedia Commons:", e.message);
  }
  return null;
}


async function descargarImagenBuffer(url) {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "CobraKaiBot-WA/1.0 (https://github.com/programador024/CobraKaiBot-WA; contact@example.com)",
        "Referer": "https://commons.wikimedia.org/",
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      console.error(`[IMG] HTTP ${res.status} al descargar: ${url}`);
      return null;
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (contentType && !contentType.startsWith("image/")) {
      console.error(`[IMG] Content-Type no válido (${contentType}) en: ${url}`);
      return null;
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return buffer.length > 0 ? buffer : null;
  } catch (e) {
    console.error("[IMG] Error descargando buffer de imagen:", e.message);
    return null;
  }
}

async function buscarEnGoogle(query, limite = 5) {
  const serperKey = (global.SERPER_API_KEY || "").trim();

  // 1. Busqueda con Serper (VIP)
  try {
    if (serperKey) {
      const resSerper = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": serperKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          q: query,
          gl: "mx",
          hl: "es",
          num: limite,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const dataSerper = await resSerper.json().catch(() => null);

      if (resSerper.ok && Array.isArray(dataSerper?.organic) && dataSerper.organic.length > 0) {
        const textoVip = dataSerper.organic
          .slice(0, limite)
          .map((item) => `🔹 *${item.title}*\n${item.link}`)
          .join("\n\n");

        return { texto: textoVip, modo: "vip" };
      } else {
        console.error(
          "[SEARCH] Serper sin resultados o error:",
          resSerper.status,
          dataSerper?.message || "Sin items",
        );
      }
    }
  } catch (e) {
    console.error("[SEARCH] Error en Serper API:", e.message);
  }

  // 2. Respaldo con duckduckgo-search (Gratis)
  try {
    const ddgModule = await import("duckduckgo-search");
    const searchFn =
      ddgModule.search || ddgModule.default?.search || ddgModule.default;

    if (typeof searchFn === "function") {
      const ddgData = await searchFn(query, { maxResults: limite });
      const lista = Array.isArray(ddgData) ? ddgData : ddgData?.results || [];

      if (lista.length > 0) {
        const textoDdg = lista
          .slice(0, limite)
          .map((item) => {
            const titulo = item.title || item.heading || query;
            const enlace = item.url || item.href || item.link || "";
            return `🔹 *${titulo}*\n${enlace}`;
          })
          .filter((txt) => txt.includes("http"))
          .join("\n\n");

        if (textoDdg) {
          return { texto: textoDdg, modo: "gratis" };
        }
      }
    }
  } catch (e) {
    console.error("[SEARCH] Error en paquete duckduckgo-search:", e.message);
  }

  // 3. Busqueda gratuita con DuckDuckGo Lite (Gratis)
  try {
    const ddgLiteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
    const res = await fetch(ddgLiteUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "es-MX,es;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const html = await res.text();
      const resultRegex =
        /<a[^>]*class=['"]result-link['"][^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;

      const resultados = [];
      let match;
      while ((match = resultRegex.exec(html)) !== null && resultados.length < limite) {
        let cleanUrl = match[1];
        if (cleanUrl.includes("uddg=")) {
          cleanUrl = decodeURIComponent(cleanUrl.split("uddg=")[1].split("&")[0]);
        }
        if (cleanUrl.startsWith("//")) cleanUrl = "https:" + cleanUrl;
        const cleanTitle = match[2].replace(/<[^>]+>/g, "").trim();

        if (cleanUrl.startsWith("http")) {
          resultados.push(`🔹 *${cleanTitle || query}*\n${cleanUrl}`);
        }
      }

      if (resultados.length > 0) {
        return { texto: resultados.join("\n\n"), modo: "gratis" };
      }
    }
  } catch (e) {
    console.error("[SEARCH] Error en DuckDuckGo Lite:", e.message);
  }

  // 4. Busqueda gratuita con Wikipedia en Español (Gratis)
  try {
    const wikiUrl = `https://es.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
      query,
    )}&limit=${limite}&namespace=0&format=json`;

    const resWiki = await fetch(wikiUrl, {
      headers: { "User-Agent": "CobraKaiBot-WA/1.0" },
      signal: AbortSignal.timeout(8000),
    });

    if (resWiki.ok) {
      const dataWiki = await resWiki.json();
      const titulos = dataWiki[1] || [];
      const enlaces = dataWiki[3] || [];

      if (titulos.length > 0 && enlaces.length > 0) {
        const resultadosWiki = [];
        for (let i = 0; i < Math.min(titulos.length, limite); i++) {
          resultadosWiki.push(`🔹 *${titulos[i]}*\n${enlaces[i]}`);
        }
        return { texto: resultadosWiki.join("\n\n"), modo: "gratis" };
      }
    }
  } catch (e) {
    console.error("[SEARCH] Error en respaldo Wikipedia:", e.message);
  }

  return { texto: "❌ No se encontraron resultados para la búsqueda.", modo: "gratis" };
}

function calcularEdad(fechaNacimientoStr) {
  if (!fechaNacimientoStr) return "No especificada";
  const [year, month, day] = fechaNacimientoStr.split("-").map(Number);
  if (!year || !month || !day) return "Formato inválido";

  const hoy = new Date();
  let edad = hoy.getFullYear() - year;
  const mesActual = hoy.getMonth() + 1;
  const diaActual = hoy.getDate();

  if (mesActual < month || (mesActual === month && diaActual < day)) {
    edad--;
  }
  return isNaN(edad) || edad < 0 ? "Formato inválido" : `${edad} años`;
}

function normalizarRespuestaTrivia(texto = "") {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function coincideRespuestaTrivia(respuestaUsuarioNorm, respuestasValidas = []) {
  if (!respuestaUsuarioNorm) return false;
  return respuestasValidas.some((resp) => {
    const esperada = normalizarRespuestaTrivia(resp);
    if (!esperada) return false;
    return (
      respuestaUsuarioNorm === esperada ||
      respuestaUsuarioNorm.includes(esperada)
    );
  });
}

function obtenerFechaHoraRespuesta(pais, timeZone) {
  const ahora = new Date();

  const fechaReal = ahora.toLocaleDateString("es-ES", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const horaReal = ahora.toLocaleTimeString("es-ES", {
    timeZone,
    hour12: true,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return { fechaReal, horaReal, pais, timeZone };
}

function getFechaHoraPorNumero(jid, msg = null) {
  try {
    let jidReal = jid || "";

    if (msg) {
      const candidateJids = [
        msg.key?.participantAlt,
        msg.key?.remoteJidAlt,
        msg.key?.participant,
        msg.key?.remoteJid,
        msg.participant,
        msg.message?.extendedTextMessage?.contextInfo?.participant,
      ];

      for (const cand of candidateJids) {
        if (
          cand &&
          typeof cand === "string" &&
          cand.endsWith("@s.whatsapp.net")
        ) {
          jidReal = cand;
          break;
        }
      }
    }

    let numeroLimpio = jidReal.split("@")[0].split(":")[0].replace(/\D/g, "");

    const usuarioBD = db
      .prepare(
        "SELECT pais FROM usuarios WHERE jid = ? OR jid = ? OR numero = ?",
      )
      .get(jid, jidReal, numeroLimpio);

    if (usuarioBD && usuarioBD.pais) {
      const matchBD = COUNTRY_PREFIX_MAP.find(
        (c) => c.country === usuarioBD.pais,
      );
      if (matchBD) {
        return obtenerFechaHoraRespuesta(usuarioBD.pais, matchBD.timeZone);
      }

      const timezones = ct.getTimezonesForCountry(usuarioBD.pais);
      if (timezones && timezones.length > 0) {
        return obtenerFechaHoraRespuesta(usuarioBD.pais, timezones[0].name);
      }
    }

    const esLid =
      jidReal.endsWith("@lid") ||
      (numeroLimpio.startsWith("75") && numeroLimpio.length > 13);

    if (!esLid && numeroLimpio) {
      const coincidencia = COUNTRY_PREFIX_MAP.find((item) =>
        numeroLimpio.startsWith(item.prefix),
      );

      if (coincidencia) {
        return obtenerFechaHoraRespuesta(
          coincidencia.country,
          coincidencia.timeZone,
        );
      }

      const phoneNumber = parsePhoneNumberFromString("+" + numeroLimpio);
      if (phoneNumber && phoneNumber.isValid() && phoneNumber.country) {
        const paisDetectado = phoneNumber.country;
        const timezones = ct.getTimezonesForCountry(paisDetectado);
        const tz =
          timezones && timezones.length > 0 ? timezones[0].name : "UTC";
        return obtenerFechaHoraRespuesta(paisDetectado, tz);
      }
    }

    return obtenerFechaHoraRespuesta("MX", "America/Mexico_City");
  } catch (error) {
    console.error("Error al detectar fecha/hora por número:", error);
    return obtenerFechaHoraRespuesta("MX", "America/Mexico_City");
  }
}

function getBotJid(sock) {
  const rawId = sock?.user?.id;
  if (!rawId) return null;
  return rawId.split(":")[0].split("@")[0] + "@s.whatsapp.net";
}
function getBotLid(sock) {
  return sock?.user?.lid ? sock.user.lid.split(":")[0] + "@lid" : null;
}
function isBotAdminCheck(participants, sock) {
  const botJid = getBotJid(sock);
  const botLid = getBotLid(sock);
  const p = participants.find(
    (x) => x.id === botJid || x.id === botLid || x.jid === botJid,
  );
  return p && !!p.admin;
}
function isSenderAdminCheck(participants, sender) {
  const p = participants.find((x) => x.id === sender || x.jid === sender);
  return p && !!p.admin;
}
function getTarget(msg, args) {
  if (msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length) {
    return msg.message.extendedTextMessage.contextInfo.mentionedJid[0];
  }
  if (args[0] && args[0].includes("@"))
    return args[0].replace("@", "") + "@s.whatsapp.net";
  return null;
}

function loadWarns() {
  if (!fs.existsSync(WARN_FILE)) fs.writeFileSync(WARN_FILE, "{}");
  return JSON.parse(fs.readFileSync(WARN_FILE));
}

function saveWarns(data) {
  fs.writeFileSync(WARN_FILE, JSON.stringify(data, null, 2));
}

// Función auxiliar para procesar sanciones por insultos
async function processarSancionInsulto(
  sock,
  from,
  sender,
  senderNumber,
  isGroup,
  msg,
) {
  let warns = loadWarns();
  const targetKey = `insultos_${from}`;
  if (!warns[targetKey]) warns[targetKey] = {};
  if (!warns[targetKey][sender])
    warns[targetKey][sender] = { count: 0, reasons: [] };

  warns[targetKey][sender].count += 1;
  warns[targetKey][sender].reasons.push("Uso de lenguaje ofensivo / groserías");
  saveWarns(warns);

  const count = warns[targetKey][sender].count;

  // Intentar eliminar el mensaje ofensivo si el bot puede
  try {
    await sock.sendMessage(from, { delete: msg.key });
  } catch (e) {}

  if (count >= 3) {
    if (isGroup) {
      const meta = await sock.groupMetadata(from);
      const esBotAdmin = isBotAdminCheck(meta.participants, sock);

      await sock.sendMessage(
        from,
        {
          text: `🚫 *LÍMITE DE FALTAS ALCANZADO*\n\n@${senderNumber} acumuló 3 advertencias por insultos. Procedo a retirarlo del grupo.`,
          mentions: [sender],
          contextInfo: Marca_SikaOfc,
        },
        { quoted: msg },
      );

      if (esBotAdmin) {
        try {
          await sock.groupParticipantsUpdate(from, [sender], "remove");
        } catch (e) {}
      }
    } else {
      // Bloqueo real en chat privado guardándolo en SQLite
      db.prepare(
        "INSERT OR IGNORE INTO bloqueos_privados (jid) VALUES (?)",
      ).run(sender);

      await sock.sendMessage(
        from,
        {
          text: `🚫 *BLOQUEO DE SEGURIDAD PERMANENTE*\n\nHas acumulado 3 advertencias por faltar al respeto en el chat privado. Has sido bloqueado y ya no responderé a tus mensajes.`,
        },
        { quoted: msg },
      );
    }

    // Limpiar completamente el registro del usuario en warns.json
    delete warns[targetKey][sender];
    if (Object.keys(warns[targetKey]).length === 0) {
      delete warns[targetKey];
    }
    saveWarns(warns);
  } else {
    await sock.sendMessage(
      from,
      {
        text: `⚠️ *ADVERTENCIA DE COMPORTAMIENTO (${count}/3)*\n\n@${senderNumber}, por favor modera tu lenguaje. Acumular 3 advertencias provocará tu ${isGroup ? "expulsión del grupo" : "bloqueo permanente"}.`,
        mentions: [sender],
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
  }
}

// Auxiliar para obtener las iniciales del país según el número ingresado en consola
function obtenerCodigoPaisPorNumeroConsola(numeroLimpio) {
  if (!numeroLimpio) return "";
  // Buscar coincidencia en el mapa de prefijos
  const coincidencia = COUNTRY_PREFIX_MAP.find((item) => numeroLimpio.startsWith(item.prefix));
  if (coincidencia) {
    return `(${coincidencia.country}) `;
  }
  // Fallback usando libphonenumber-js si no se halla en el mapeo estático
  try {
    const phoneNumberParsed = parsePhoneNumberFromString("+" + numeroLimpio);
    if (phoneNumberParsed && phoneNumberParsed.isValid() && phoneNumberParsed.country) {
      return `(${phoneNumberParsed.country}) `;
    }
  } catch (e) {}
  return ""; // En blanco si no se logra identificar
}

// Conexión a WhatsApp Bot
let updateIntervalStarted = false;
let isReconnecting = false;
let pairingRetryCount = 0;
const MAX_PAIRING_RETRIES = 4;

async function connectToWhatsApp(isReconnect = false, pairingContext = null) {
  // Evitar limpiar la consola en reconexiones para que no se borre el código en pantalla
  if (!isReconnect) {
    mostrarBannerConsole();
  }
  const anchoTerminal = process.stdout.columns || 80;

  const authFolder = "auth_info_baileys";
  const credsFile = path.join(authFolder, "creds.json");
  const hasSession = fs.existsSync(credsFile);

  let usePairingCode = pairingContext?.usePairingCode || false;
  let phoneNumber = pairingContext?.phoneNumber || "";
  let codeAlreadyGenerated = pairingContext?.codeAlreadyGenerated || false;

  if (!hasSession && !isReconnect && !usePairingCode) {
    const lineasMenu = [
      "Selecciona el método de vinculación:",
      " 1. Escanear Código QR",
      " 2. Código de vinculación (Número de teléfono)",
      "",
    ];

    lineasMenu.forEach((linea) => {
      const padding = Math.max(
        0,
        Math.floor((anchoTerminal - linea.length) / 2),
      );
      console.log(" ".repeat(padding) + linea);
    });

    const textoPregunta = "Escribe el número de la opción (1 o 2): ";
    const paddingPregunta = Math.max(
      0,
      Math.floor((anchoTerminal - textoPregunta.length) / 2),
    );
    const opcion = await question(" ".repeat(paddingPregunta) + textoPregunta);

    if (opcion === "2") {
      usePairingCode = true;
      pairingRetryCount = 0;

      if (fs.existsSync(authFolder)) {
        try {
          fs.rmSync(authFolder, { recursive: true, force: true });
        } catch (e) {}
      }
      fs.mkdirSync(authFolder, { recursive: true });

      let detectedCountry = "MX";
      let detectedPrefix = "52";

      try {
        const resIp = await axios.get("https://freeipapi.com", {
          timeout: 3500,
        });
        const code = resIp.data?.countryCode;
        if (code && typeof code === "string") {
          detectedCountry = code.toUpperCase();
          const findMap = COUNTRY_PREFIX_MAP.find(
            (c) => c.country === detectedCountry,
          );
          if (findMap) detectedPrefix = findMap.prefix;
        }
      } catch (e) {}

      const textoPromptTel = `Escribe tu número con código de país: Ej: ${detectedCountry} ${detectedPrefix}12314567890`;
      const paddingTel = Math.max(
        0,
        Math.floor((anchoTerminal - textoPromptTel.length) / 2),
      );

      console.log("");
      const inputPhone = await question(
        " ".repeat(paddingTel) + textoPromptTel + "\n> ",
      );
      let cleanPhone = inputPhone.replace(/\D/g, "");

      // Normalizar números de México (12 dígitos -> agregar el '1' móvil obligatorio de WhatsApp)
      if (cleanPhone.startsWith("52") && cleanPhone.length === 12) {
        cleanPhone = "521" + cleanPhone.slice(2);
      }

      if (cleanPhone && cleanPhone.length >= 10) {
        phoneNumber = cleanPhone;
        const tagPais = obtenerCodigoPaisPorNumeroConsola(phoneNumber);
        console.log(
          `\x1b[32m[INFO] Número asignado para vinculación: ${tagPais}+${phoneNumber}\x1b[0m`,
        );
      } else {
        phoneNumber = "";
        console.log(`\x1b[31m[ERROR] No ingresaste un número válido.\x1b[0m`);
        return;
      }
    } else {
      const textoEspera = "⌛ Esperando generación del Código QR...";
      const paddingEspera = Math.max(
        0,
        Math.floor((anchoTerminal - textoEspera.length) / 2),
      );
      console.log("\n" + " ".repeat(paddingEspera) + textoEspera);
    }
  } else if (hasSession && !usePairingCode) {
    const msgSesion = "🔄 Sesión encontrada, conectando a WhatsApp...";
    const paddingSesion = Math.max(
      0,
      Math.floor((anchoTerminal - msgSesion.length) / 2),
    );
    console.log("\x1b[33m%s\x1b[0m", " ".repeat(paddingSesion) + msgSesion);
  }

  const { state, saveCreds } = await useMultiFileAuthState(authFolder);

  const customBrowser = usePairingCode
    ? Browsers.macOS("Chrome")
    : Browsers.appropriate("Chrome");

   let waVersion;
  try {
    const webVer = await fetchLatestWaWebVersion();
    if (webVer?.isLatest && Array.isArray(webVer.version)) {
      waVersion = webVer.version;
    } else {
      const baileysVer = await fetchLatestBaileysVersion();
      if (Array.isArray(baileysVer?.version)) {
        waVersion = baileysVer.version;
      }
    }
  } catch (e) {}

  const sock = makeWASocket({
    logger: pino({ level: "silent" }),
    auth: state,
    ...(waVersion ? { version: waVersion } : {}),
    printQRInTerminal: false,
    syncFullHistory: false,
    browser: customBrowser,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
  });

  let pairingRequested = codeAlreadyGenerated;
  let socketClosed = false;

  const solicitarCodigoSeguro = async () => {
    if (
      socketClosed ||
      !usePairingCode ||
      sock.authState.creds.registered ||
      !phoneNumber ||
      pairingRequested
    ) {
      return;
    }
    pairingRequested = true;

    try {
      const tagPais = obtenerCodigoPaisPorNumeroConsola(phoneNumber);
      console.log(
        `\x1b[36m[INFO] Solicitando código de vinculación para: ${tagPais}+${phoneNumber}...\x1b[0m`,
      );
      const code = await sock.requestPairingCode(phoneNumber);
      codeAlreadyGenerated = true;

      const lineaSep = "========================================";
      const msgCodigoColor = `📌 TU CÓDIGO DE VINCULACIÓN ES: \x1b[32m${code}\x1b[0m`;

      console.log(
        "\n" +
          " ".repeat(Math.max(0, Math.floor((anchoTerminal - lineaSep.length) / 2))) +
          lineaSep,
      );
      console.log(
        " ".repeat(
          Math.max(
            0,
            Math.floor(
              (anchoTerminal -
                msgCodigoColor.replace(/\x1b\[\d+m/g, "").length) /
                2,
            ),
          ),
        ) + msgCodigoColor,
      );
      console.log(
        " ".repeat(Math.max(0, Math.floor((anchoTerminal - lineaSep.length) / 2))) +
          lineaSep +
          "\n",
      );
      console.log(
        "\x1b[33m[!] Tienes 2 minutos (120s) para ingresarlo en WhatsApp antes de que caduque.\x1b[0m\n",
      );
    } catch (e) {
      pairingRequested = false;
      console.error(
        `❌ Error al solicitar código de vinculación: ${e?.message || e}`,
      );
    }
  };

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // Esperar a que Baileys emita `qr` (indica que el handshake con WhatsApp ya terminó)
    if (
      qr &&
      usePairingCode &&
      !sock.authState.creds.registered &&
      !codeAlreadyGenerated
    ) {
      await solicitarCodigoSeguro();
    }

    if (qr && !usePairingCode && !hasSession) {
      console.log("");
      qrcode.generate(qr, { small: true }, (qrcodeStr) => {
        const lineasQr = qrcodeStr.split("\n");
        lineasQr.forEach((linea) => {
          if (linea.trim().length > 0) {
            const paddingQr = Math.max(
              0,
              Math.floor((anchoTerminal - linea.length) / 2),
            );
            console.log(" ".repeat(paddingQr) + linea);
          }
        });
      });
    }

    if (connection === "close") {
      socketClosed = true;

      const statusCode =
        lastDisconnect?.error?.output?.statusCode ||
        lastDisconnect?.error?.statusCode;
      const reasonText = lastDisconnect?.error?.message || "desconocido";
      const isLoggedOut = statusCode === DisconnectReason.loggedOut;
      const isRestartRequired = statusCode === DisconnectReason.restartRequired;
      const isRegistered = Boolean(sock.authState.creds.registered);

      console.log(
        `\x1b[33m[WS CLOSE] código=${statusCode ?? "N/A"} | motivo=${reasonText}\x1b[0m`,
      );

      if (isLoggedOut) {
        if (isReconnecting) return;
        isReconnecting = true;
        pairingRetryCount = 0;

        console.log("⚠️ Sesión cerrada o desvinculada. Eliminando credenciales...");
        try {
          fs.rmSync(authFolder, { recursive: true, force: true });
        } catch (err) {}

        setTimeout(() => {
          isReconnecting = false;
          connectToWhatsApp(false, null);
        }, 2000);
        return;
      }

      if (usePairingCode && !isRegistered && !isRestartRequired) {
        pairingRetryCount += 1;
        if (pairingRetryCount > MAX_PAIRING_RETRIES) {
          console.error(
            "\x1b[31m[ERROR] WhatsApp cerró la vinculación repetidamente. Revisa el número, tu red/VPN en Termux o intenta con QR (opción 1).\x1b[0m",
          );
          try {
            fs.rmSync(authFolder, { recursive: true, force: true });
          } catch (e) {}
          isReconnecting = false;
          return;
        }
      }

      if (!isReconnecting) {
        isReconnecting = true;
        const esperaMs = isRestartRequired ? 1500 : 4000;
        console.log(
          isRestartRequired
            ? "🔄 Reinicio requerido por WhatsApp para completar vinculación..."
            : `⏳ Reconectando en segundo plano esperando tu código (intento ${pairingRetryCount}/${MAX_PAIRING_RETRIES})...`,
        );

        const nextContext =
          usePairingCode && !isRegistered
            ? { usePairingCode, phoneNumber, codeAlreadyGenerated }
            : null;

        setTimeout(() => {
          isReconnecting = false;
          connectToWhatsApp(true, nextContext);
        }, esperaMs);
      }
    } else if (connection === "open") {
      isReconnecting = false;
      pairingRetryCount = 0;

      const b1 = "=============================================";
      const b2 = "🐍 CobraKaiBot conectado con éxito a WhatsApp";
      const pB1 = Math.max(0, Math.floor((anchoTerminal - b1.length) / 2));
      const pB2 = Math.max(0, Math.floor((anchoTerminal - b2.length) / 2));

      console.log("\x1b[36m%s\x1b[0m", "\n" + " ".repeat(pB1) + b1);
      console.log("\x1b[32m%s\x1b[0m", " ".repeat(pB2) + b2);
      console.log("\x1b[36m%s\x1b[0m", " ".repeat(pB1) + b1 + "\n");

      verificarYActualizarBot(sock);
      if (!updateIntervalStarted) {
        updateIntervalStarted = true;
        setInterval(() => verificarYActualizarBot(sock), 1800000);
      }
    }
  });

  sock.ev.on("creds.update", saveCreds);


  // --- EVENTO DE PARTICIPANTES (BIENVENIDA Y DESPEDIDA CON FRASES DIVERTIDAS) ---
  sock.ev.on("group-participants.update", async (update) => {
    try {
      const { id: groupJid, participants, action } = update;

      const config = db
        .prepare(
          "SELECT bienvenida, despedida FROM grupos_config WHERE jid = ?",
        )
        .get(groupJid);

      if (!config || (config.bienvenida === 0 && config.despedida === 0))
        return;

      const groupMetadata = await sock.groupMetadata(groupJid);
      const groupName = groupMetadata.subject;
      const groupDesc = groupMetadata.desc
        ? groupMetadata.desc.toString()
        : "> *¡Strike First. Strike Hard. No Mercy!* 🐍"; //Si no tiene descripción lo ponemos por default

      // ARRAYS DE MENSAJES DIVERTIDOS 
      const frasesBienvenida = [
        `👋 ¡Miren quién decidió unirse al dojo! Bienvenido/a @{userNumber}. Más te vale calentar bien antes de pisar el tatami. 🥋`,
        `🚨 ¡Alerta de nuevo recluta! @{userNumber} ha entrado al territorio. Aquí se entrena duro o te vas a la banca. 🦅`,
        `⚔️ ¡Un nuevo retador aparece! Bienvenido/a @{userNumber}. Demuestra de qué estás hecho.`,
        `🔥 ¡Strike First! Bienvenido/a @{userNumber}. Trae tu mejor técnica o el Sensei te pondrá a hacer mil lagartijas. 💪`,
        `☯️ ¡El equilibrio ha llegado! Bienvenido/a @{userNumber}. Recuerda: el karate es para defensa, pero aquí nos encanta el combate.`,
        `🤠 ¡Epa @{userNumber}! Entraste bajo tu propio riesgo a este grupo. Acomódate y saca el chisme, ¡sin piedad! 🐍`,
        `🥳 ¡Por fin alguien con buena actitud! Bienvenido/a @{userNumber}. Aquí todos estamos un poco locos, pero te va a encantar.`,
      ];

      const frasesDespedida = [
        `🚪 Alguien no aguantó el estilo de Cobra Kai... @{userNumber} ha abandonado el barco. ¡Sin piedad hasta en la huida! 🤖`,
        `💸 Se nos fue @{userNumber}. Seguro se enteró de que aquí cobramos renta en puntos del dojo y se asustó. 🏃‍♂️`,
        `🏃‍♂️ ¡Soldado caído! @{userNumber} aplicó la de "ir por cigarros" y no volvió a la lona. Se le extrañará... o tal vez no. 🤔`,
        `👋 @{userNumber} ha salido del grupo. Dejemos un minuto de silencio... Bueno, ya pasó, ¿quién sigue en el torneo? 🥋`,
        `🗡️ No aguantó el calor del combate. @{userNumber} se retiró como un perdedor. ¡No Mercy! 🐍`,
        `💥 ¡Eliminado del torneo All Valley! @{userNumber} decidió abandonar el grupo. ¡Nos vemos en el próximo combate! 🏆`,
      ];

      for (const num of participants) {
        const userNumber = num.split("@")[0].replace(/\D/g, "");

        let userPic;
        try {
          userPic = await sock.profilePictureUrl(num, "image");
        } catch {
          userPic = "./img/cobrakai_menu.png";
        }

        // --- BIENVENIDA (action === 'add') ---
        if (action === "add" && config.bienvenida === 1) {
          const fraseRandomAdd = frasesBienvenida[
            Math.floor(Math.random() * frasesBienvenida.length)
          ].replace(/\{userNumber\}/g, userNumber);

          const textoBienvenida =
            `┌───  *¡BIENVENIDO/A!*  ───┐\n` +
            `│\n` +
            `├  ${fraseRandomAdd}\n` +
            `├  📌 Estás en: *${groupName}*\n` +
            `│\n` +
            `├───  *DESCRIPCIÓN Y REGLAS*  ───\n` +
            `│\n` +
            `${groupDesc
              .split("\n")
              .map((line) => `├  ${line}`)
              .join("\n")}\n` +
            `│\n` +
            `├───  *INFORMACIÓN*  ───\n` +
            `│\n` +
            `├  🤖 Usa */menu* para ver los comandos disponibles.\n` +
            `│\n` +
            `└────────────────────────┘`;

          await sock.sendMessage(groupJid, {
            image:
              typeof userPic === "string" && userPic.startsWith("http")
                ? { url: userPic }
                : fs.readFileSync(userPic),
            caption: textoBienvenida,
            mentions: [num],
            contextInfo: Marca_SikaOfc,
          });
        }

        // --- DESPEDIDA (action === 'remove') ---
        if (action === "remove" && config.despedida === 1) {
          const fraseRandomRemove = frasesDespedida[
            Math.floor(Math.random() * frasesDespedida.length)
          ].replace(/\{userNumber\}/g, userNumber);

          const textoDespedida =
            `┌───  *¡HASTA LUEGO!*  ───┐\n` +
            `│\n` +
            `├  ${fraseRandomRemove}\n` +
            `├  📌 Grupo: *${groupName}*\n` +
            `│\n` +
            `└────────────────────────┘`;

          await sock.sendMessage(groupJid, {
            image:
              typeof userPic === "string" && userPic.startsWith("http")
                ? { url: userPic }
                : fs.readFileSync(userPic),
            caption: textoDespedida,
            mentions: [num],
            contextInfo: Marca_SikaOfc,
          });
        }
      }
    } catch (error) {
      console.error("Error en group-participants.update:", error);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue;

      const from = msg.key.remoteJid;
      const isGroup = from.endsWith("@g.us");

      // Agregamos filtro para bloquear usuario por insulto
      const sender = msg.key.participant || from;

      // FILTRO DE BLOQUEO PRIVADO 
      if (!isGroup) {
        const estaBloqueado = db
          .prepare("SELECT jid FROM bloqueos_privados WHERE jid = ?")
          .get(sender);
        if (estaBloqueado) {
          continue; // Ignora por completo cualquier mensaje o comando de este usuario
        }
      }

      const body =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        msg.message.imageMessage?.caption ||
        "";
      // Agregar multiplefijos permitidos: / , . , # , !
     const trimmedBody = body.trim();
      const prefixRegex = global.prefix || /^[./!#]/;
      // Prefijo por default "/"
      let normalizedBody = trimmedBody;
      if (trimmedBody.length > 0 && prefixRegex.test(trimmedBody)) {
        const sinPrefijo = trimmedBody.slice(1).trimStart();
        normalizedBody = "/" + sinPrefijo;
      }

      const args = normalizedBody.split(/\s+/);
      const command = (args.shift() || "").toLowerCase();

      // Detectar usuario
      const senderNumber = sender.split("@")[0].replace(/\D/g, "");
      const pushName = msg.pushName || "Usuario";

      // SISTEMA ANTILINK AUTOMÁTICO
      if (isGroup) {
        const configGrupo = db
          .prepare("SELECT antilink FROM grupos_config WHERE jid = ?")
          .get(from);

        if (configGrupo && configGrupo.antilink === 1) {
          const linkWhatsappRegex = /chat\.whatsapp\.com\/[a-zA-Z0-9]{20,26}/i;

          if (linkWhatsappRegex.test(body)) {
            const meta = await sock.groupMetadata(from);
            const esSenderAdmin = isSenderAdminCheck(meta.participants, sender);

            if (!esSenderAdmin) {
              const esBotAdmin = isBotAdminCheck(meta.participants, sock);

              try {
                await sock.sendMessage(from, { delete: msg.key });
              } catch (e) {}

              if (esBotAdmin) {
                try {
                  await sock.groupParticipantsUpdate(from, [sender], "remove");
                  await sock.sendMessage(from, {
                    text: `🚫 *ANTILINK ACTIVADO*\n\nEl usuario @${senderNumber} ha sido eliminado por enviar enlaces de otros grupos de WhatsApp.`,
                    mentions: [sender],
                    contextInfo: Marca_SikaOfc,
                  });
                } catch (e) {
                  console.error("Error al expulsar usuario por AntiLink:", e);
                }
              } else {
                await sock.sendMessage(from, {
                  text: `⚠️ *ENLACE DETECTADO*\n\n@${senderNumber} envió un enlace pero no puedo eliminarlo porque no soy administrador del grupo.`,
                  mentions: [sender],
                });
              }
              continue;
            }
          }
        }
      }

     // SISTEMA ANTIINSULTOS (PRIVADO Y GRUPOS)
let aplicarAntiInsultos = false;
if (isGroup) {
  const confG = db
    .prepare("SELECT antiinsultos FROM grupos_config WHERE jid = ?")
    .get(from);
  if (confG && confG.antiinsultos === 1) {
    aplicarAntiInsultos = true;
  }
} else {
  aplicarAntiInsultos = true; // En privado siempre activo por seguridad
}

if (aplicarAntiInsultos && FiltroAntiinsultoMsj(body)) {
  if (isGroup) {
    const meta = await sock.groupMetadata(from);
    if (!isSenderAdminCheck(meta.participants, sender)) {
      await processarSancionInsulto(
        sock,
        from,
        sender,
        senderNumber,
        isGroup,
        msg,
      );
      continue;
    }
  } else {
    await processarSancionInsulto(
      sock,
      from,
      sender,
      senderNumber,
      isGroup,
      msg,
    );
    continue;
  }
}

      const comandosProtegidos = [
        "/base64pro",
        "/sikadojoweb",
        "/img",
        "/play",
        "/ytmp4",
        "/search",
        "/aisticker",
        "/toimg",
        "/s",
      ];

      const esComandoRestringido = comandosProtegidos.includes(command);

      if (esComandoRestringido) {
        const usuarioBD = db
          .prepare("SELECT * FROM usuarios WHERE jid = ?")
          .get(sender);

        if (!usuarioBD) {
          await sock.sendMessage(
            from,
            {
              text: `⚠️ *Acceso Restringido*\n\nPara utilizar las herramientas de descargas, IA y APKs debes registrarte en el bot.\n\n*Escribe:* /reg Rol | AAAA-MM-DD | Nombre\n*Ejemplo:*\n/reg Karateca | 2000-05-20 | ${pushName}`,
              mentions: [sender],
            },
            { quoted: msg },
          );
          continue;
        }
      }


      // VALIDADOR AUTOMÁTICO DE PARTIDAS DE TTT (GATO)
      if (tttPartidas.has(from) && !command.startsWith("/")) {
        const partida = tttPartidas.get(from);

        // Verificar si quien escribe es uno de los dos jugadores
        if (sender !== partida.jugadorX && sender !== partida.jugadorO) {
          continue; // Ignorar si habla un espectador ajeno a la partida
        }

        // Verificar si es el turno del usuario
        if (sender !== partida.turno) {
          await sock.sendMessage(
            from,
            {
              text: `⏳ Espera tu turno. Le toca mover a @${partida.turno.split("@")[0]}`,
              mentions: [partida.turno],
            },
            { quoted: msg },
          );
          continue;
        }

        const movimiento = parseInt(trimmedBody);
        if (isNaN(movimiento) || movimiento < 1 || movimiento > 9) {
          continue; // Si no manda un número válido del 1 al 9, lo ignoramos para que hable normal si quiere
        }

        const index = movimiento - 1;
        // Verificar si la casilla ya está ocupada
        if (
          partida.tablero[index] === "❌" ||
          partida.tablero[index] === "⭕"
        ) {
          await sock.sendMessage(
            from,
            { text: "⚠️ Esa casilla ya está ocupada. Elige otra del 1 al 9." },
            { quoted: msg },
          );
          continue;
        }

        // Marcar la casilla según el jugador
        const esX = sender === partida.jugadorX;
        partida.tablero[index] = esX ? "❌" : "⭕";

        // Función interna para verificar ganadores
        const verificarGanador = (t) => {
          const combinaciones = [
            [0, 1, 2],
            [3, 4, 5],
            [6, 7, 8], // Horizontales
            [0, 3, 6],
            [1, 4, 7],
            [2, 5, 8], // Verticales
            [0, 4, 8],
            [2, 4, 6], // Diagonales
          ];
          for (const [a, b, c] of combinaciones) {
            if (t[a] && t[a] === t[b] && t[a] === t[c]) {
              return t[a];
            }
          }
          return null;
        };

        const ganador = verificarGanador(partida.tablero);
        const tableroLleno = partida.tablero.every(
          (casilla) => casilla === "❌" || casilla === "⭕",
        );

        if (ganador) {
          tttPartidas.delete(from); // Fin de partida
          const textoGanador =
            `🎉 *¡PARTIDA FINALIZADA!* 🎉\n\n` +
            `🏆 *¡Tenemos un ganador:* @${senderNumber}!\n\n` +
            `┌───┬───┬───┐\n` +
            `│ ${partida.tablero[0]} │ ${partida.tablero[1]} │ ${partida.tablero[2]} │\n` +
            `├───┼───┼───┤\n` +
            `│ ${partida.tablero[3]} │ ${partida.tablero[4]} │ ${partida.tablero[5]} │\n` +
            `├───┼───┼───┤\n` +
            `│ ${partida.tablero[6]} │ ${partida.tablero[7]} │ ${partida.tablero[8]} │\n` +
            `└───┴───┴───┘`;

          await sock.sendMessage(
            from,
            {
              text: textoGanador,
              mentions: [sender],
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
          continue;
        }

        if (tableroLleno) {
          tttPartidas.delete(from); // Fin de partida por empate
          const textoEmpate =
            `🤝 *¡EMPATE!* 🤝\n\n` +
            `El tablero se ha llenado y nadie ganó.\n\n` +
            `┌───┬───┬───┐\n` +
            `│ ${partida.tablero[0]} │ ${partida.tablero[1]} │ ${partida.tablero[2]} │\n` +
            `├───┼───┼───┤\n` +
            `│ ${partida.tablero[3]} │ ${partida.tablero[4]} │ ${partida.tablero[5]} │\n` +
            `├───┼───┼───┤\n` +
            `│ ${partida.tablero[6]} │ ${partida.tablero[7]} │ ${partida.tablero[8]} │\n` +
            `└───┴───┴───┘`;

          await sock.sendMessage(
            from,
            { text: textoEmpate, contextInfo: Marca_SikaOfc },
            { quoted: msg },
          );
          continue;
        }

        // Cambiar turno al siguiente jugador
        partida.turno = esX ? partida.jugadorO : partida.jugadorX;

        const textoTurno =
          `🎮 *TURNO DE JUEGO* 🎮\n\n` +
          `┌───┬───┬───┐\n` +
          `│ ${partida.tablero[0]} │ ${partida.tablero[1]} │ ${partida.tablero[2]} │\n` +
          `├───┼───┼───┤\n` +
          `│ ${partida.tablero[3]} │ ${partida.tablero[4]} │ ${partida.tablero[5]} │\n` +
          `├───┼───┼───┤\n` +
          `│ ${partida.tablero[6]} │ ${partida.tablero[7]} │ ${partida.tablero[8]} │\n` +
          `└───┴───┴───┘\n\n` +
          `👉 Turno de: @${partida.turno.split("@")[0]}`;

        await sock.sendMessage(
          from,
          {
            text: textoTurno,
            mentions: [partida.turno],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

// VALIDADOR AUTOMÁTICO DE TRIVIA ACTIVA
if (triviasActivas.has(from) && !command.startsWith("/")) {
  const triviaActual = triviasActivas.get(from);
  const respuestaUsuarioNorm = normalizarRespuestaTrivia(trimmedBody);

  if (coincideRespuestaTrivia(respuestaUsuarioNorm, triviaActual.respuestas)) {
    if (triviaActual.timer) clearTimeout(triviaActual.timer);
    triviasActivas.delete(from);

    try {
      db.prepare(
        `
        INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, victorias)
        VALUES (?, ?, ?, 10, 1)
        ON CONFLICT(jid) DO UPDATE SET
          puntos = puntos + 10,
          victorias = victorias + 1,
          nombre = COALESCE(NULLIF(EXCLUDED.nombre, ''), juegos_stats.nombre)
      `,
      ).run(sender, sender, pushName);
    } catch (e) {
      console.error("[TRIVIA STATS]:", e.message);
    }

    await sock.sendMessage(
      from,
      {
        text: `🎉 ¡CORRECTO! @${senderNumber} adivinó la respuesta.\n\n🏆 *Respuesta:* ${triviaActual.respuestas[0].toUpperCase()}\n_Has ganado 10 puntos en el ranking._`,
        mentions: [sender],
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
    continue;
  }
}

      // VALIDADOR AUTOMÁTICO DE RETO MATEMÁTICO
      if (mathActivos.has(from) && !command.startsWith("/")) {
        const mathActual = mathActivos.get(from);

        // Limpiamos la respuesta del usuario por si incluye espacios o símbolos extra
        const respuestaUsuario = trimmedBody.replace(/\s+/g, "");

        if (respuestaUsuario === mathActual.resultado.toString()) {
          // Limpiar el temporizador para que no se mande el mensaje automático después
          clearTimeout(mathActual.timer);
          mathActivos.delete(from);

          // Sumar puntos y victorias en la tabla de juegos_stats
          try {
            db.prepare(
              `
              INSERT INTO juegos_stats (jid, puntos, victorias) VALUES (?, 10, 1)
              ON CONFLICT(jid) DO UPDATE SET puntos = puntos + 10, victorias = victorias + 1
            `,
            ).run(sender);
          } catch (e) {}

          await sock.sendMessage(
            from,
            {
              text: `🎉 *¡EXCELENTE @${senderNumber}!* Le atinaste al reto matemático.\n\n🔢 *Resultado correcto:* ${mathActual.resultado}\n_Has ganado 10 puntos en el ranking._`,
              mentions: [sender],
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
          continue;
        }
      }

      // Menu principal
      if (command === "/menu" || command === "/start") {
        const { fechaReal, horaReal, pais, timeZone } = getFechaHoraPorNumero(
          sender,
          msg,
        );

        const usuarioBD = db
          .prepare("SELECT nombre_completo FROM usuarios WHERE jid = ?")
          .get(sender);
        const nombreParaLog = usuarioBD
          ? usuarioBD.nombre_completo
          : pushName || "Usuario";

        console.log(
          `[MENU1] Usuario:${nombreParaLog} |País:${pais} |Zona:${timeZone} |Hora:${horaReal}`,
        );

        const response =
          `╭─── ⟨ *COBRA KAI - WA* ⟩ ───╮\n` +
          `│ 🤖 *Bot:* CobraKai Bot V1\n` +
          `│ 👑 *Creador:* SikaOfc\n` +
          `│ 📅 ${fechaReal} │ 🕒 ${horaReal}\n` +
          `│ 🌎 *País:* ${pais} (${isGroup ? "👥 Grupo" : "👤 Privado"})\n` +
          `│ ⌨️ *Prefijo:* [ / ] *(acepta . # !)*\n` +
          `│ 👤 *User:* @${senderNumber}\n` +
          `╰────────────────────────╯\n\n` +
          `¡Oss, *${nombreParaLog}*! Bienvenido a tu dojo virtual. 🦅\n\n` +
          `╭━━━ ⚡ *PRINCIPAL* ⚡━━━╮\n` +
          `┃ 🦅 /menu - Menú principal\n` +
          `┃ 🦅 /info - Prefijos y ayuda\n` +
          `┃ 🦅 /vip - Información VIP\n` +
          `┃ 🦅 /ping - Velocidad del bot\n` +
          `┃ 🦅 /status - Estado del sistema\n` +
          `┃ 🦅 /creador - Información dev\n` +
          `┗ 🦅 /repo - Repositorio oficial\n\n` +
          `╭━━━ 🔐 *REGISTRO* 🔐━━━╮\n` +
          `┃ 🥋 /reg Rol | Fecha | Nombre\n` +
          `┃ 🥋 /perfil - Ver tu tarjeta\n` +
          `┃ 🥋 /edituser - Actualizar datos\n` +
          `┗ 🥋 /deleteusuario - Borrar perfil\n\n` +
          `╭━━━ 👥 *GRUPO & DOJO* ━━━╮\n` +
          `┃ ⚔️ /tagall - Invocación general\n` +
          `┃ ⚔️ /addadmin - Promover bot\n` +
          `┃ ⚔️ /link - Enlace del grupo\n` +
          `┃ ⚔️ /extgrup - Menú de admins\n` +
          `┗ ⚔️ /gamegroup - Zona de juegos\n\n` +
          `╭━━━ 🚀 *EXTRAS & IA* ━━━╮\n` +
          `┃ 🏮 /appsyextra - APKs e IA [🔒]\n` +
          `┃ 🏮 /canteleg - Canal Telegram\n` +
          `┃ 🏮 /canyoutub - Canal YouTube\n` +
          `┃ 🏮 /paginaweb - Sitio web oficial\n` +
          `┗ 🏮 /paypalme - Apoya el proyecto\n\n` +
          `> *¡Strike First. Strike Hard. No Mercy!* 🐍`;

        await sock.sendMessage(
          from,
          {
            image: { url: "./img/cobrakai_menu.png" },
            caption: response,
            mentions: [sender],
          },
          { quoted: msg },
        );

        await sock.sendMessage(from, {
          text: "📌 *Canal Oficial de Telegram*",
          contextInfo: MarcaCanal_SikaOfc,
        });
      }

      if (command === "/info") {
        const textoInfo =
          `┌───  *INFORMACIÓN DEL BOT*  ───┐\n` +
          `│\n` +
          `├  🤖 *Bot:* CobraKaiBot V1\n` +
          `├  👑 *Creador:* SikaOfc\n` +
          `├  ⌨️ *Prefijos aceptados:* / , . , # , !\n` +
          `│\n` +
          `├───  *EJEMPLOS DE USO*  ───\n` +
          `│\n` +
          `├  👉 /menu\n` +
          `├  👉 .menu\n` +
          `├  👉 #menu\n` +
          `└  👉 !menu\n\n` +
          `_¡Hola @${senderNumber}, usa cualquiera de estos símbolos antes de tus comandos!_ 🚀`;

        await sock.sendMessage(
          from,
          { text: textoInfo, mentions: [sender], contextInfo: Marca_SikaOfc },
          { quoted: msg },
        );
      }


      // COMANDO /vip (Información de funciones VIP y estado de motores)
        if (command === "/vip") {
          const searchVipActivo = Boolean(global.SERPER_API_KEY);
          const imgMotoresActivos = [];
          if (global.UNSPLASH_ACCESS_KEY) imgMotoresActivos.push("Unsplash");
          if (global.GOOGLE_API_KEY && global.GOOGLE_CX)
            imgMotoresActivos.push("Google Custom Search");
          if (global.PEXELS_API_KEY) imgMotoresActivos.push("Pexels");
          if (global.PIXABAY_API_KEY) imgMotoresActivos.push("Pixabay");

          const imgVipTexto =
            imgMotoresActivos.length > 0
              ? `🟢 Activo (${imgMotoresActivos.join(", ")})`
              : "🟡 Respaldo gratuito (Wikimedia)";

          const searchVipTexto = searchVipActivo
            ? "🟢 Activo (Serper API)"
            : "🟡 Respaldo gratuito (DDG / Wikipedia)";

          const textoVip =
            `┌─── 💎 *COBRAKAI BOT - ZONA VIP* 💎 ───┐\n` +
            `│\n` +
            `├  🤖 *Bot:* CobraKai Bot V1\n` +
            `├  👑 *Creador:* SikaOfc\n` +
            `├  📊 *Cuota diaria:* ${LIMITE_DIARIO_APIS} usos/día por usuario\n` +
            `│\n` +
            `├─── ⚙️ *ESTADO DE MOTORES* ───\n` +
            `│\n` +
            `├  🔎 */search:* ${searchVipTexto}\n` +
            `├  🖼️ */img:* ${imgVipTexto}\n` +
            `│\n` +
            `├─── ✨ *BENEFICIOS & ACCESO* ───\n` +
            `│\n` +
            `├  ⚡ Respuestas más rápidas y precisas en\n` +
            `│  búsquedas web e imágenes de alta calidad.\n` +
            `├  🛡️ Respaldos automáticos si un proveedor\n` +
            `│  no está disponible o no tiene clave.\n` +
            `├  ☕ Apoya el proyecto con */paypalme* o\n` +
            `│  solicita información con */creador*\n` +
            `│  y */soporte*.\n` +
            `│\n` +
            `└──────────────────────────────┘\n\n` +
            `_¡Hola @${senderNumber}! Si administras el bot, agrega tus API keys en el archivo \`.env\` para activar los motores VIP._ 🚀`;

          await sock.sendMessage(
            from,
            {
              text: textoVip,
              mentions: [sender],
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg }
          );
        }


      if (command === "/creador") {
        const textoCreador = `┌───*INFORMACIÓN DEL CREADOR*─┐
│
├  *Desarrollador:* SikaOfc
├  *Proyecto:* CobraKaiBot V1 🤖
│
├───  *REDES OFICIALES*  ───
│
├  📢 /canteleg - Canal de Telegram
├  🎥 /canyoutub - Canal de YouTube
├  🌐 /paginaweb - Sitio Web Oficial
│
├───  *APOYA EL PROYECTO*  ───
│
├  ☕ /paypalme - Donación por PayPal
├  📧 /soporte - Contacto directo
│
└────────────────────────┘

_¡Hola! @${senderNumber}, Gracias por usar el bot y apoyar el proyecto!_ 🚀`;

        await sock.sendMessage(
          from,
          { text: textoCreador, mentions: [sender] },
          { quoted: msg },
        );
      }

      if (command === "/repo" || command === "/github") {
        await sock.sendMessage(
          from,
          {
            text: "📦 *REPOSITORIO DEL BOT*\n\nClona este bot y ejecútalo en tu propio servidor o dispositivo:\n🔗git clone https://github.com/programador024/CobraKaiBot-WA.git",
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
      }

      if (command === "/ping") {
        const startTime = Date.now();
        const enviado = await sock.sendMessage(
          from,
          { text: "🏓 Probando conexión...", contextInfo: Marca_SikaOfc },
          { quoted: msg },
        );
        const latencia = Date.now() - startTime;
        await sock.sendMessage(from, {
          text: `🏓 *¡PONG!*\n⏱ *Latencia:* ${latencia}ms`,
          contextInfo: Marca_SikaOfc,
          edit: enviado.key,
        });
      }

      if (command === "/status" || command === "/estado") {
        const { fechaReal, horaReal, pais } = getFechaHoraPorNumero(
          sender,
          msg,
        );

        const uptimeMs = Date.now() - startTimeBot;
        const segundos = Math.floor((uptimeMs / 1000) % 60);
        const minutos = Math.floor((uptimeMs / (1000 * 60)) % 60);
        const horas = Math.floor((uptimeMs / (1000 * 60 * 60)) % 24);
        const dias = Math.floor(uptimeMs / (1000 * 60 * 60 * 24));
        const uptimeTexto = `${dias}d ${horas}h ${minutos}m ${segundos}s`;

        const estadoConexion = "🟢 Conectado";

        const respuestaEstado =
          `╭───◈ ESTADO DEL BOT ◈───╮\n` +
          `│ 🤖 Bot: CobraKai Bot V1\n` +
          `│ 🌐 Estado: ${estadoConexion}\n` +
          `│ ⏱️ Tiempo activo: ${uptimeTexto}\n` +
          `│ 📅 Fecha: ${fechaReal}\n` +
          `│ 🕒 Hora: ${horaReal} (${pais})\n` +
          `╰────────────────────────╯\n\n` +
          `_CobraKaiBot se encuentra operando correctamente._ 🚀`;

        await sock.sendMessage(
          from,
          {
            text: respuestaEstado,
            mentions: [sender],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
      }

      if (command === "/tagall" || command === "/todos") {
        if (!isGroup) {
          await sock.sendMessage(
            from,
            { text: "⚠️ Este comando solo se puede usar en grupos." },
            { quoted: msg },
          );
          continue;
        }
        const groupMetadata = await sock.groupMetadata(from);
        const participants = groupMetadata.participants;
        let texto = `📢 *INVOCACIÓN GENERAL*\n📌 *Grupo:* ${groupMetadata.subject}\n👥 *Miembros:* ${participants.length}\n\n`;
        const mentions = [];

        for (let mem of participants) {
          texto += `@${mem.id.split("@")[0]}\n`;
          mentions.push(mem.id);
        }

        await sock.sendMessage(
          from,
          { text: texto, mentions: mentions, contextInfo: Marca_SikaOfc },
          { quoted: msg },
        );
      }

      if (command === "/addadmin") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️ Este comando solo se puede usar en grupos" },
            { quoted: msg },
          );
        }

        try {
          const groupMetadata = await sock.groupMetadata(from);

          const botJid = getBotJid(sock);
          const botLid = getBotLid(sock);
          const participants = groupMetadata.participants;

          const senderPart = participants.find(
            (p) => p.id === sender || p.jid === sender,
          );
          const isSenderAdmin = senderPart && !!senderPart.admin;

          if (!isSenderAdmin) {
            return sock.sendMessage(
              from,
              { text: "❌ Solo los admins del grupo pueden usar /addadmin" },
              { quoted: msg },
            );
          }

          const botPart = participants.find(
            (p) => p.id === botJid || p.id === botLid || p.jid === botJid,
          );
          const isBotAdmin = botPart && !!botPart.admin;

          if (isBotAdmin) {
            return sock.sendMessage(
              from,
              { text: "✅ Ya soy admin, ahora puedes usar /link" },
              { quoted: msg },
            );
          }

          if (!botJid) {
  return sock.sendMessage(
    from,
    { text: "❌ No pude identificar mi JID en este momento, intenta de nuevo." },
    { quoted: msg },
  );
}

          try {
            await sock.groupParticipantsUpdate(from, [botJid], "promote");
            const newMetadata = await sock.groupMetadata(from);
            const newBotPart = newMetadata.participants.find(
              (p) => p.id === botJid || p.id === botLid || p.jid === botJid,
            );
            if (newBotPart && newBotPart.admin) {
              return sock.sendMessage(
                from,
                { text: "✅ ¡Listo! Ahora ya soy admin. Escribe /link" },
                { quoted: msg },
              );
            }
          } catch (e) {}

          return sock.sendMessage(
            from,
            {
              text: "❌ Según WhatsApp aún no soy admin.\n\nHazme admin manualmente una vez desde info del grupo y luego ya funcionará /link automático.",
            },
            { quoted: msg },
          );
        } catch (e) {
          console.log("Error /addadmin:", e);
          await sock.sendMessage(
            from,
            { text: "❌ Error al verificar admin" },
            { quoted: msg },
          );
        }
      }

      if (command === "/link") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️ Este comando solo se puede utilizar en grupos." },
            { quoted: msg },
          );
        }

        try {
          const groupMetadata = await sock.groupMetadata(from);

          const botJid = getBotJid(sock);
          const botLid = getBotLid(sock);

          const botPart = groupMetadata.participants.find(
            (p) => p.id === botJid || p.id === botLid || p.jid === botJid,
          );
          const isBotAdmin = botPart && !!botPart.admin;

          if (!isBotAdmin) {
            return sock.sendMessage(
              from,
              {
                text: `❌ Según WhatsApp aún no soy admin.\n\nHazme admin manual y luego escribe /addadmin para verificar.`,
              },
              { quoted: msg },
            );
          }

          const inviteCode = await sock.groupInviteCode(from);
          const link = `https://chat.whatsapp.com/${inviteCode}`;

          let groupPic;
          try {
            groupPic = await sock.profilePictureUrl(from, "image");
          } catch {
            groupPic = "./img/cobrakai_menu.png";
          }

          const response =
            `🔗 *ENLACE DE INVITACIÓN DEL GRUPO* 🔗\n\n` +
            `📌 *Grupo:* ${groupMetadata.subject}\n` +
            `👥 *Miembros:* ${groupMetadata.participants.length}\n` +
            `🔗 *Enlace:* ${link}`;

          await sock.sendMessage(
            from,
            {
              image:
                typeof groupPic === "string" && groupPic.startsWith("http")
                  ? { url: groupPic }
                  : fs.readFileSync(groupPic),
              caption: response,
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        } catch (e) {
          console.log("Error en comando /link:", e);
          await sock.sendMessage(
            from,
            { text: `❌ Error: ${e.message}` },
            { quoted: msg },
          );
        }
      }

      if (command === "/canteleg") {
        await sock.sendMessage(
          from,
          {
            text: "Sígueme en mi Canal de Telegram para estar actualizado:\nhttps://t.me/md_sikadojo",
          },
          { quoted: msg },
        );
      }

      if (command === "/canyoutub") {
        await sock.sendMessage(
          from,
          {
            text: "Sígueme en mi Canal de Youtube:\nhttps://www.youtube.com/@prog_sikaofc",
          },
          { quoted: msg },
        );
      }

      if (command === "/paginaweb") {
        await sock.sendMessage(
          from,
          { text: "Sígueme en mi Página Web:\nhttps://sikadojoweb.kesug.com" },
          { quoted: msg },
        );
      }

      if (command === "/paypalme") {
        await sock.sendMessage(from, {
          text: "Apoyame con una donación para un cafe,\npara mejorar el bot:\nhttps://www.paypal.com/paypalme/SikaOfc",
        });
      }

  if (command === "/soporte") {
  const email = "programadorgamer025@gmail.com";
  const asunto = "Soporte con programador024";
  const mensaje = "Hola, quisiera mas detalles sobre sus servicios";

  await sock.sendMessage(
    from,
    {
      text:
        `📧 *SOPORTE DIRECTO*\n\n` +
        `✉️ *Correo:* ${email}\n` +
        `📌 *Asunto:* ${asunto}\n` +
        `📝 *Mensaje:*\n${mensaje}\n\n` +
        `_Toca el correo para abrir tu app de correo (Gmail) o copia estos datos si tu WhatsApp no abre el enlace automáticamente._`,
    },
    { quoted: msg }
  );
}


      if (command.startsWith("/reg")) {
        const existe = db
          .prepare("SELECT * FROM usuarios WHERE jid = ?")
          .get(sender);
        if (existe) {
          await sock.sendMessage(
            from,
            {
              text: `⚠️ Ya estás registrado como *${existe.nombre_completo}*`,
              mentions: [sender],
            },
            { quoted: msg },
          );
          continue;
        }

        const argsText = body.slice(4).trim();
        const partes = argsText.split("|").map((p) => p.trim());

        if (partes.length < 2 || !partes[1].match(/^\d{4}-\d{2}-\d{2}$/)) {
          await sock.sendMessage(
            from,
            {
              text: `⚠️ *Uso correcto del registro:*\n\n/reg Rol | AAAA-MM-DD | Nombre\n\n*Ejemplo:*\n/reg Karateca | 2000-08-15 | ${pushName}`,
            },
            { quoted: msg },
          );
          continue;
        }

        const rolIngresado = partes[0] || "Usuario";
        const fechaNacimiento = partes[1];
        const nombreFinal = partes[2] || pushName;

        const { pais } = getFechaHoraPorNumero(sender, msg);

        let fotoUrl = "";
        try {
          fotoUrl = await sock.profilePictureUrl(sender, "image");
        } catch {}

        db.prepare(
          `
          INSERT INTO usuarios (jid, numero, nombre_completo, pais, rol, fecha_nacimiento, foto, fecha_registro) 
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
        `,
        ).run(
          sender,
          senderNumber,
          nombreFinal,
          pais,
          rolIngresado,
          fechaNacimiento,
          fotoUrl,
        );

        const edadCalculada = calcularEdad(fechaNacimiento);

        await sock.sendMessage(
          from,
          {
            text: `✅ *Registro exitoso*\n\n👤 Nombre: ${nombreFinal}\n📞 Phone: @${senderNumber}\n🎂 Edad: ${edadCalculada}\n🌎 País: ${pais}\n🎭 Rol: ${rolIngresado}\n\n¡Ya puedes usar todos los comandos restringidos!\nO ejecutar el comando /perfil , para ver tus datos completos.`,
            mentions: [sender],
          },
          { quoted: msg },
        );
      }

      if (command.startsWith("/edituser")) {
        const existe = db
          .prepare("SELECT * FROM usuarios WHERE jid = ?")
          .get(sender);
        if (!existe) {
          await sock.sendMessage(
            from,
            {
              text: `❌ No estás registrado. Escribe /reg para crear tu perfil.`,
            },
            { quoted: msg },
          );
          continue;
        }

        const argsText = body.slice(9).trim();
        const partes = argsText.split("|").map((p) => p.trim());

        if (partes.length < 2 || !partes[1].match(/^\d{4}-\d{2}-\d{2}$/)) {
          await sock.sendMessage(
            from,
            {
              text: `⚠️ *Uso correcto para editar:*\n\n/edituser NuevoRol | AAAA-MM-DD | NuevoNombre\n\n*Ejemplo:*\n/edituser Karateca | 1998-11-20 | ${existe.nombre_completo}`,
            },
            { quoted: msg },
          );
          continue;
        }

        const nuevoRol = partes[0] || existe.rol;
        const nuevaFechaNac = partes[1] || existe.fecha_nacimiento;
        const nuevoNombre = partes[2] || existe.nombre_completo;

        let fotoUrl = existe.foto;
        try {
          fotoUrl = await sock.profilePictureUrl(sender, "image");
        } catch {}

        db.prepare(
          `
          UPDATE usuarios 
          SET nombre_completo = ?, rol = ?, fecha_nacimiento = ?, foto = ? 
          WHERE jid = ?
        `,
        ).run(nuevoNombre, nuevoRol, nuevaFechaNac, fotoUrl, sender);

        await sock.sendMessage(
          from,
          {
            text: `✅ *Perfil actualizado con éxito*\n\nEscribe */perfil* para ver los cambios.`,
            mentions: [sender],
          },
          { quoted: msg },
        );
      }

      if (command === "/perfil") {
        const user = db
          .prepare("SELECT * FROM usuarios WHERE jid = ?")
          .get(sender);

        if (!user) {
          await sock.sendMessage(
            from,
            {
              text: `❌ No estás registrado. Escribe /reg para registrarte.`,
              mentions: [sender],
            },
            { quoted: msg },
          );
        } else {
          // Consultar estadísticas de juegos si existen (si no, devuelve valores por defecto)
          const stats = db
            .prepare(
              "SELECT dojo, puntos, victorias FROM juegos_stats WHERE jid = ?",
            )
            .get(sender);

          const edadCalculada = calcularEdad(user.fecha_nacimiento);

          // Definir estado del dojo según si ya lo eligió o no
          let dojoInfo = "👤 Sin Dojo (Usa */dojo* para elegir)";
          let puntosInfo = "0";
          let victoriasInfo = "0";

          if (stats && stats.dojo && stats.dojo !== "Ninguno") {
            dojoInfo =
              stats.dojo === "Cobra Kai" ? "🦅 Cobra Kai" : "☯️ Miyagi-Do";
            puntosInfo = stats.puntos;
            victoriasInfo = stats.victorias;
          }

          const captionPerfil =
            `👤 *TU PERFIL DE USUARIO* 👤\n\n` +
            `📝 *Nombre:* ${user.nombre_completo}\n` +
            `📞 *Phone:* @${senderNumber}\n` +
            `🎂 *Edad:* ${edadCalculada}\n` +
            `🌎 *País:* ${user.pais}\n` +
            `🎭 *Rol:* ${user.rol}\n` +
            `📅 *Registro:* ${user.fecha_registro}\n\n` +
            `🥋 *ESTADÍSTICAS DE COMBATE* 🥋\n` +
            `🏫 *Dojo:* ${dojoInfo}\n` +
            `🏆 *Puntos:* \`${puntosInfo}\`\n` +
            `🎯 *Victorias:* \`${victoriasInfo}\`\n\n` +
            `> ⚡ Usa /dojo para unirte a un bando y\n> ⚔️ /combate para ganar puntos.`;

          if (user.foto) {
            await sock.sendMessage(
              from,
              {
                image: { url: user.foto },
                caption: captionPerfil,
                mentions: [sender],
                contextInfo: Marca_SikaOfc,
              },
              { quoted: msg },
            );
          } else {
            await sock.sendMessage(
              from,
              {
                text: captionPerfil,
                mentions: [sender],
                contextInfo: Marca_SikaOfc,
              },
              { quoted: msg },
            );
          }
        }
      }

      if (command === "/deleteusuario") {
        const del = db
          .prepare("DELETE FROM usuarios WHERE jid = ?")
          .run(sender);
        if (del.changes > 0) {
          await sock.sendMessage(
            from,
            { text: `🗑️ Perfil borrado @${senderNumber}`, mentions: [sender] },
            { quoted: msg },
          );
        } else {
          await sock.sendMessage(
            from,
            { text: `❌ No tienes perfil registrado.` },
            { quoted: msg },
          );
        }
      }

      // Menu admin group
      if (command === "/extgrup") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const { fechaReal, horaReal, pais, timeZone } = getFechaHoraPorNumero(
          sender,
          msg,
        );

        const usuarioBD = db
          .prepare("SELECT nombre_completo FROM usuarios WHERE jid = ?")
          .get(sender);
        const nombreParaLog = usuarioBD
          ? usuarioBD.nombre_completo
          : pushName || "Usuario";

        console.log(
          `[MENU2] Usuario:${nombreParaLog} |País:${pais} |Zona:${timeZone} |Hora:${horaReal}`,
        );

        const response =
          `╭─── ⟨ *ADMINISTRACIÓN* ⟩ ───╮\n` +
          `│ 🤖 *Bot:* CobraKai Bot V1\n` +
          `│ 👑 *Creador:* SikaOfc\n` +
          `│ 📅 ${fechaReal} │ 🕒 ${horaReal}\n` +
          `│ 🌎 *País:* ${pais} (${isGroup ? "👥 Grupo" : "👤 Privado"})\n` +
          `│ ⌨️ *Prefijo:* [ / ] *(acepta . # !)*\n` +
          `│ 👤 *User:* @${senderNumber}\n` +
          `╰────────────────────────╯\n\n` +
          `¡Atención, *${nombreParaLog}*! Panel de control exclusivo para líderes del dojo. 🛡️\n\n` +
          `╭━━━ 👥 *GESTIÓN DE MIEMBROS* ━━━╮\n` +
          `┃ ⚔️ /hidetag <texto> - Mención oculta\n` +
          `┃ ⚔️ /kick <@user> - Expulsar usuario\n` +
          `┃ ⚔️ /promote <@user> - Dar admin\n` +
          `┗ ⚔️ /demote <@user> - Quitar admin\n\n` +
          `╭━━━ ⚙️ *AJUSTES DEL GRUPO* ━━━╮\n` +
          `┃ 🛡️ /open - Abrir grupo\n` +
          `┃ 🛡️ /close - Cerrar grupo\n` +
          `┃ 🛡️ /setname <texto> - Cambiar nombre\n` +
          `┃ 🛡️ /setdesc <texto> - Cambiar descrip\n` +
          `┗ 🛡️ /revoke - Restablecer enlace\n\n` +
          `╭━━━ 🤖 *AUTOMA/SEGURIDAD* ━━━╮\n` +
          `┃ 🏮 /chatauto <on/off> - Abrar bot\n` +
          `┃ 🏮 /welcome <on/off> - Bienvenidas\n` +
          `┃ 🏮 /goodbye <on/off> - Despedidas\n` +
          `┃ 🏮 /antilink <on/off> - Anti enlaces\n` +
          `┗ 🏮 /antiinsul <on/off>-Antigroserías\n\n` +
          `╭━━━ ⚠️ *SISTEMA DE FALTAS* ━━━╮\n` +
          `┃ ⚡ /warn <@user> <motivo> - Advertir\n` +
          `┃ ⚡ /warns <@user> - Ver faltas\n` +
          `┃ ⚡ /delwarn <@user> - Quitar falta\n` +
          `┗ ⚡ /resetwarn <@user> - Borrar adv\n\n` +
          `> *Nota:* Comandos exclusivos para administradores del grupo. 🦅`;

        await sock.sendMessage(
          from,
          {
            image: { url: "./img/cobrakai_menu2.png" },
            caption: response,
            mentions: [sender],
          },
          { quoted: msg },
        );

        await sock.sendMessage(from, {
          text: "📌 *Canal Oficial de Telegram*",
          contextInfo: MarcaCanal_SikaOfc,
        });
      }

      if (command === "/hidetag") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠Solo grupos" },
            { quoted: msg },
          );
        }
        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) {
          return sock.sendMessage(
            from,
            { text: "⚠ Solo los administradores pueden usar /hidetag" },
            { quoted: msg },
          );
        }

        const textHidetag = args.join(" ") || "✔️Atención a todos";
        const mentions = meta.participants.map((p) => p.id);
        await sock.sendMessage(
          from,
          { text: textHidetag, mentions: mentions },
          { quoted: msg },
        );
      }

      if (command === "/kick") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️Solo grupos" },
            { quoted: msg },
          );
        }
        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender))
          return sock.sendMessage(
            from,
            { text: "⚠Solo admins" },
            { quoted: msg },
          );
        if (!isBotAdminCheck(meta.participants, sock))
          return sock.sendMessage(
            from,
            { text: "❌No soy admin" },
            { quoted: msg },
          );

        const target = getTarget(msg, args);
        if (!target)
          return sock.sendMessage(
            from,
            { text: "⚠Etiqueta a alguien, ejemplo: /kick @usuario" },
            { quoted: msg },
          );
          const botIdActual = sock?.user?.id?.split(":")[0];
         if (botIdActual && target.includes(botIdActual))
          return sock.sendMessage(
            from,
            { text: "❌No me puedo sacar a mí mismo" },
            { quoted: msg },
          );

        await sock.groupParticipantsUpdate(from, [target], "remove");
        await sock.sendMessage(
          from,
          { text: "✔️Usuario eliminado" },
          { quoted: msg },
        );
      }

      if (command === "/promote" || command === "/demote") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️ Solo grupos" },
            { quoted: msg },
          );
        }

        try {
          const meta = await sock.groupMetadata(from);

          if (!isSenderAdminCheck(meta.participants, sender)) {
            return sock.sendMessage(
              from,
              { text: "⚠️ Solo admins" },
              { quoted: msg },
            );
          }

          if (!isBotAdminCheck(meta.participants, sock)) {
            return sock.sendMessage(
              from,
              { text: "❌ No soy admin" },
              { quoted: msg },
            );
          }

          const target = getTarget(msg, args);
          if (!target) {
            return sock.sendMessage(
              from,
              { text: `⚠️ Usa: ${command} @usuario` },
              { quoted: msg },
            );
          }

          const action = command === "/promote" ? "promote" : "demote";
          await sock.groupParticipantsUpdate(from, [target], action);

          const textoRespuesta =
            action === "promote"
              ? `✔️ @${target.split("@")[0]} ahora es administrador.`
              : `✔ @${target.split("@")[0]} ya no es administrador.`;

          await sock.sendMessage(
            from,
            {
              text: textoRespuesta,
              mentions: [target],
            },
            { quoted: msg },
          );
        } catch (error) {
          console.error("Error en promote/demote:", error);
          await sock.sendMessage(
            from,
            {
              text: "❌ Ocurrió un error al intentar cambiar el rol del usuario.",
            },
            { quoted: msg },
          );
        }
      }
if (command === "/chatauto") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️ Este comando solo se puede utilizar dentro de un grupo." },
            { quoted: msg },
          );
        }

        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) {
          return sock.sendMessage(
            from,
            { text: "❌ Solo los administradores pueden configurar las respuestas automáticas." },
            { quoted: msg },
          );
        }

        const opcion = args[0]?.toLowerCase();
        if (opcion !== "on" && opcion !== "off") {
          return sock.sendMessage(
            from,
            { text: "⚠️ *Uso correcto:*\n\n• */chatauto on*\n• */chatauto off*" },
            { quoted: msg },
          );
        }

        const estado = opcion === "on" ? 1 : 0;
        db.prepare(
          `INSERT INTO grupos_config (jid, chat_auto) VALUES (?, ?)
           ON CONFLICT(jid) DO UPDATE SET chat_auto = ?`,
        ).run(from, estado, estado);

        await sock.sendMessage(
          from,
          {
            text: `🤖 Respuestas automáticas de saludo/despedida/gracias ${estado === 1 ? "activadas 🟢" : "desactivadas 🔴"}`,
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );

        if (estado === 1) {
          const mensajeGuiaChatAuto =
            `💡 *GUÍA DE INTERACCIÓN CON EL BOT* 💡\n\n` +
            `Para que el bot responda automáticamente en el chat, menciónalo o etiquétalo junto con tu mensaje:\n\n` +
            `👋 *Saludo:*\n` +
            `└─ _“Hola bot, ¿cómo estás?”_ o _“Buenas cobra kai”_\n\n` +
            `🙏 *Agradecimiento:*\n` +
            `└─ _“Gracias bot por la ayuda”_\n\n` +
            `🚪 *Despedida:*\n` +
            `└─ _“Adiós cobra kai, hasta luego”_ o _“Chao bot”_\n\n` +
            `⏳ _Nota: Tiene un cooldown de 12 segundos por usuario para evitar spam._ 🐍`;

          await sock.sendMessage(
            from,
            {
              text: mensajeGuiaChatAuto,
              contextInfo: Marca_SikaOfc,
            },
          );
        }
      }

      if (command === "/welcome" || command === "/bienvenida") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) {
          return sock.sendMessage(
            from,
            {
              text: "❌ Solo los administradores pueden activar o desactivar la bienvenida.",
            },
            { quoted: msg },
          );
        }

        const opcion = args[0]?.toLowerCase();
        if (opcion !== "on" && opcion !== "off") {
          return sock.sendMessage(
            from,
            { text: "⚠ Uso correcto: */welcome on* o */welcome off*" },
            { quoted: msg },
          );
        }

        const estado = opcion === "on" ? 1 : 0;
        db.prepare(
          `INSERT INTO grupos_config (jid, bienvenida) VALUES (?, ?) 
           ON CONFLICT(jid) DO UPDATE SET bienvenida = ?`,
        ).run(from, estado, estado);

        await sock.sendMessage(
          from,
          {
            text: `✅ Mensaje de bienvenida ${estado === 1 ? "activado 🟢" : "desactivado 🔴"}`,
          },
          { quoted: msg },
        );
      }

      if (command === "/goodbye" || command === "/despedida") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) {
          return sock.sendMessage(
            from,
            {
              text: "❌ Solo los administradores pueden activar o desactivar la despedida.",
            },
            { quoted: msg },
          );
        }

        const opcion = args[0]?.toLowerCase();
        if (opcion !== "on" && opcion !== "off") {
          return sock.sendMessage(
            from,
            { text: "⚠️ Uso correcto: */goodbye on* o */goodbye off*" },
            { quoted: msg },
          );
        }

        const estado = opcion === "on" ? 1 : 0;
        db.prepare(
          `INSERT INTO grupos_config (jid, despedida) VALUES (?, ?) 
           ON CONFLICT(jid) DO UPDATE SET despedida = ?`,
        ).run(from, estado, estado);

        await sock.sendMessage(
          from,
          {
            text: `✅ Mensaje de despedida ${estado === 1 ? "activado 🟢" : "desactivado 🔴"}`,
          },
          { quoted: msg },
        );
      }

      if (command === "/revoke") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠Solo grupos" },
            { quoted: msg },
          );
        }
        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender))
          return sock.sendMessage(
            from,
            { text: "⚠️Solo admins" },
            { quoted: msg },
          );
        if (!isBotAdminCheck(meta.participants, sock))
          return sock.sendMessage(
            from,
            { text: "❌No soy admin" },
            { quoted: msg },
          );

        await sock.groupRevokeInvite(from);
        const code = await sock.groupInviteCode(from);
        await sock.sendMessage(
          from,
          {
            text: `✔️Link reseteado\n🔗 Nuevo: https://chat.whatsapp.com/${code}`,
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
      }

      if (command === "/antilink") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) {
          return sock.sendMessage(
            from,
            {
              text: "❌ Solo los administradores del grupo pueden configurar el AntiLink.",
            },
            { quoted: msg },
          );
        }

        const opcion = args[0]?.toLowerCase();
        if (opcion !== "on" && opcion !== "off") {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ *Uso correcto:*\n\n• */antilink on* (Activa la protección)\n• */antilink off* (Desactiva la protección)",
            },
            { quoted: msg },
          );
        }

        const estado = opcion === "on" ? 1 : 0;

        db.prepare(
          `INSERT INTO grupos_config (jid, antilink) VALUES (?, ?) 
           ON CONFLICT(jid) DO UPDATE SET antilink = ?`,
        ).run(from, estado, estado);

        if (estado === 1) {
          const textoActivo =
            `🛡️ *PROTECCIÓN ANTILINK ACTIVADA* 🛡️\n\n` +
            `Queda estrictamente *prohibido* enviar enlaces de invitación a otros grupos de WhatsApp.\n\n` +
            `⚠️ *Advertencia:* Quien envíe un enlace será eliminado automáticamente del grupo.`;

          await sock.sendMessage(
            from,
            { text: textoActivo, contextInfo: Marca_SikaOfc },
            { quoted: msg },
          );
        } else {
          await sock.sendMessage(
            from,
            {
              text: "🔴 *AntiLink desactivado.* Ahora se permiten enlaces en el grupo.",
            },
            { quoted: msg },
          );
        }
      }

      if (command === "/antiinsul") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) {
          return sock.sendMessage(
            from,
            {
              text: "❌ Solo los administradores del grupo pueden configurar el AntiInsultos.",
            },
            { quoted: msg },
          );
        }

        const opcion = args[0]?.toLowerCase();
        if (opcion !== "on" && opcion !== "off") {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ *Uso correcto:*\n\n• */antiinsul on* (Activa la protección)\n• */antiinsul off* (Desactiva la protección)",
            },
            { quoted: msg },
          );
        }

        const estado = opcion === "on" ? 1 : 0;

        db.prepare(
          `INSERT INTO grupos_config (jid, antiinsultos) VALUES (?, ?) 
           ON CONFLICT(jid) DO UPDATE SET antiinsultos = ?`,
        ).run(from, estado, estado);

        if (estado === 1) {
          await sock.sendMessage(
            from,
            {
              text: "🛡️ *PROTECCIÓN ANTIINSULTOS ACTIVADA*\n\nEl bot vigilará el chat y advertirá a quienes usen lenguaje ofensivo.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        } else {
          await sock.sendMessage(
            from,
            { text: "🔴 *AntiInsultos desactivado.*" },
            { quoted: msg },
          );
        }
      }

      if (command === "/open" || command === "/close") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️Solo grupos" },
            { quoted: msg },
          );
        }
        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender))
          return sock.sendMessage(
            from,
            { text: "⚠️Solo admins" },
            { quoted: msg },
          );
        if (!isBotAdminCheck(meta.participants, sock))
          return sock.sendMessage(
            from,
            { text: "❌No soy admin" },
            { quoted: msg },
          );

        const setting =
          command === "/close" ? "announcement" : "not_announcement";
        await sock.groupSettingUpdate(from, setting);
        await sock.sendMessage(
          from,
          {
            text:
              command === "/close"
                ? "🔒Grupo cerrado, solo admins pueden hablar"
                : "🔓Grupo abierto, todos pueden hablar",
          },
          { quoted: msg },
        );
      }

      if (command === "/setname") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️Solo grupos" },
            { quoted: msg },
          );
        }
        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) return;
        if (!isBotAdminCheck(meta.participants, sock))
          return sock.sendMessage(
            from,
            { text: "❌No soy admin" },
            { quoted: msg },
          );
        const newName = args.join(" ");
        if (!newName)
          return sock.sendMessage(
            from,
            {
              text: "⚠️Escribe el nuevo nombre del grupo\nEjemplo: /setname NuevoNombre",
            },
            { quoted: msg },
          );
        await sock.groupUpdateSubject(from, newName);
        await sock.sendMessage(
          from,
          { text: `✔️Nombre del grupo cambiado a:\n${newName}` },
          { quoted: msg },
        );
      }

      if (command === "/setdesc") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️Solo grupos" },
            { quoted: msg },
          );
        }
        const meta = await sock.groupMetadata(from);
        if (!isSenderAdminCheck(meta.participants, sender)) return;
        if (!isBotAdminCheck(meta.participants, sock))
          return sock.sendMessage(
            from,
            { text: "❌No soy admin" },
            { quoted: msg },
          );
        const newDesc = args.join(" ");
        if (!newDesc)
          return sock.sendMessage(
            from,
            {
              text: "⚠Escribe la nueva descripción del grupo\nEjemplo: /setdesc NuevaDescripción",
            },
            { quoted: msg },
          );
        await sock.groupUpdateDescription(from, newDesc);
        await sock.sendMessage(
          from,
          { text: `✔️Descripción del grupo cambiada a:\n${newDesc}` },
          { quoted: msg },
        );
      }

      if (command === "/warn") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        try {
          const meta = await sock.groupMetadata(from);
          if (!isSenderAdminCheck(meta.participants, sender)) {
            return sock.sendMessage(
              from,
              { text: "❌ Solo los admins pueden dar advertencias." },
              { quoted: msg },
            );
          }
          if (!isBotAdminCheck(meta.participants, sock)) {
            return sock.sendMessage(
              from,
              {
                text: "❌ No soy admin, no puedo eliminar miembros si llegan a 3 advertencias.",
              },
              { quoted: msg },
            );
          }

          const target = getTarget(msg, args);
          if (!target) {
            return sock.sendMessage(
              from,
              {
                text: "❌ Usa: /warn @usuario + motivo\nEjemplo: /warn @usuario spam",
              },
              { quoted: msg },
            );
          }
          const botJidWarn = getBotJid(sock);
          if (botJidWarn && target.includes(botJidWarn.split("@")[0])) {
            return sock.sendMessage(
              from,
              { text: "❌ No me puedes dar una advertencia a mí." },
              { quoted: msg },
            );
          }

          let warns = loadWarns();
          if (!warns[from]) warns[from] = {};
          if (!warns[from][target])
            warns[from][target] = { count: 0, reasons: [] };

          warns[from][target].count += 1;
          const motivo = args.slice(1).join(" ") || "Sin motivo";
          warns[from][target].reasons.push(motivo);
          saveWarns(warns);

          const count = warns[from][target].count;

          if (count >= 3) {
            await sock.sendMessage(
              from,
              {
                text: `⚠ @${target.split("@")[0]} llegó a 3 advertencias:\n1. ${warns[from][target].reasons[0]}\n2. ${warns[from][target].reasons[1]}\n3. ${warns[from][target].reasons[2]}\n\nSerá expulsado del grupo.`,
                mentions: [target],
              },
              { quoted: msg },
            );

            await sock.groupParticipantsUpdate(from, [target], "remove");

            delete warns[from][target];
            if (Object.keys(warns[from]).length === 0) {
              delete warns[from];
            }
            saveWarns(warns);
          } else {
            await sock.sendMessage(
              from,
              {
                text: `⚠️ Advertencia ${count}/3 para @${target.split("@")[0]}\nMotivo: ${motivo}\nQuedan ${3 - count} advertencias para expulsión.`,
                mentions: [target],
              },
              { quoted: msg },
            );
          }
        } catch (error) {
          console.error("Error en comando /warn:", error);
        }
      }

      if (command === "/warns") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const target = getTarget(msg, args) || sender;
        let warns = loadWarns();
        const data = warns[from]?.[target];

        if (!data || data.count === 0) {
          return sock.sendMessage(
            from,
            {
              text: `✅ @${target.split("@")[0]} no tiene advertencias.`,
              mentions: [target],
            },
            { quoted: msg },
          );
        }

        let txt = `📋 Advertencias de @${target.split("@")[0]}: ${data.count}/3\n\n`;
        data.reasons.forEach((r, i) => {
          txt += `${i + 1}. ${r}\n`;
        });

        await sock.sendMessage(
          from,
          { text: txt, mentions: [target] },
          { quoted: msg },
        );
      }

      if (command === "/delwarn") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        try {
          const meta = await sock.groupMetadata(from);
          if (!isSenderAdminCheck(meta.participants, sender)) {
            return sock.sendMessage(
              from,
              { text: "❌ Solo los admins pueden remover advertencias." },
              { quoted: msg },
            );
          }

          const target = getTarget(msg, args);
          if (!target) {
            return sock.sendMessage(
              from,
              { text: "❌ Usa: /delwarn @usuario" },
              { quoted: msg },
            );
          }

          let warns = loadWarns();
          if (!warns[from]?.[target]) {
            return sock.sendMessage(
              from,
              { text: "❌ El usuario no tiene advertencias registradas." },
              { quoted: msg },
            );
          }

          warns[from][target].count -= 1;
          warns[from][target].reasons.pop();

          const nuevosWarns = warns[from][target].count;

          if (nuevosWarns <= 0) {
            delete warns[from][target];
          }

          if (Object.keys(warns[from]).length === 0) {
            delete warns[from];
          }

          saveWarns(warns);

          await sock.sendMessage(
            from,
            {
              text: `✅ Se le quitó 1 advertencia a @${target.split("@")[0]}\nAhora tiene ${nuevosWarns > 0 ? nuevosWarns : 0}/3.`,
              mentions: [target],
            },
            { quoted: msg },
          );
        } catch (error) {
          console.error("Error en comando /delwarn:", error);
        }
      }

      if (command === "/resetwarn") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        try {
          const meta = await sock.groupMetadata(from);
          if (!isSenderAdminCheck(meta.participants, sender)) {
            return sock.sendMessage(
              from,
              {
                text: "❌ Solo los admins pueden reiniciar las advertencias del grupo.",
              },
              { quoted: msg },
            );
          }

          let warns = loadWarns();

          if (warns[from]) {
            delete warns[from];
            saveWarns(warns);
          }

          await sock.sendMessage(
            from,
            { text: "✅ Todas las advertencias del grupo fueron reiniciadas." },
            { quoted: msg },
          );
        } catch (error) {
          console.error("Error en comando /resetwarn:", error);
        }
      }

      // Menu Juegos
      if (command === "/gamegroup") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠ Este comando solo se puede utilizar dentro de un grupo.",
            },
            { quoted: msg },
          );
        }

        const { fechaReal, horaReal, pais, timeZone } = getFechaHoraPorNumero(
          sender,
          msg,
        );

        const usuarioBD = db
          .prepare("SELECT nombre_completo FROM usuarios WHERE jid = ?")
          .get(sender);
        const nombreParaLog = usuarioBD
          ? usuarioBD.nombre_completo
          : pushName || "Usuario";

        console.log(
          `[MENU3] Usuario:${nombreParaLog} |País:${pais} |Zona:${timeZone} |Hora:${horaReal}`,
        );

        const response =
          `╭─── ⟨ *ZONA DE JUEGOS* ⟩ ───╮\n` +
          `│ 🤖 *Bot:* CobraKai Bot V1\n` +
          `│ 👑 *Creador:* SikaOfc\n` +
          `│ 📅 ${fechaReal} │ 🕒 ${horaReal}\n` +
          `│ 🌎 *País:* ${pais} (${isGroup ? "👥 Grupo" : "👤 Privado"})\n` +
          `│ ⌨️ *Prefijo:* [ / ] *(acepta . # !)*\n` +
          `│ 👤 *User:* @${senderNumber}\n` +
          `╰────────────────────────╯\n\n` +
          `¡Prepárate para el combate, *${nombreParaLog}*! Elige tu desafío y demuestra de qué estás hecho. 🎮\n\n` +
          `╭━━━ 🕹️ *JUEGOS BÁSICOS* ━━━╮\n` +
          `┃ 🎯 /ttt - Gato / TicTacToe\n` +
          `┃ 🎯 /ppt - Piedra, papel o tijera\n` +
          `┃ 🎯 /trivia - Adivinanzas y retos\n` +
          `┃ 🎯 /math - Reto matemático\n` +
          `┗ 🎯 /slot - Tragamonedas de la suerte\n\n` +
          `╭━━━ 🏆 *TORNEO ALL VALLEY* ━━━╮\n` +
          `┃ 🥋 /dojo - Elige tu bando marcial\n` +
          `┃ 🥋 /entrenar - Entrenamiento diario\n` +
          `┃ 🥋 /combate - Reta a un rival en duelo\n` +
          `┃ 🥋 /apostar <@user> <pts> - Duelo con apuesta\n` +
          `┃ 🥋 /mision - Misión aleatoria de dojo\n` +
          `┃ 🥋 /top - Clasificación general\n` +
          `┗ 🥋 /retoraptor - Desafía a un Sensei IA\n` +
          `┃ 🎄 /navidad - Regalo diario navideño\n` +
          `┃ 🎅 /intercambio - Amigo secreto del dojo\n\n` +
          `> *¡Strike First. Strike Hard. No Mercy!* 🦅`;

        await sock.sendMessage(
          from,
          {
            image: { url: "./img/cobrakai_menu3.png" }, 
            caption: response,
            mentions: [sender],
          },
          { quoted: msg },
        );

        await sock.sendMessage(from, {
          text: "📌 *Canal Oficial de Telegram*",
          contextInfo: MarcaCanal_SikaOfc,
        });
      }

      // SISTEMA DE JUEGOS BASICOS

      // TIC-TAC-TOE / GATO INTERACTIVO
      if (command === "/ttt") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            { text: "⚠️ Este juego solo se puede jugar en grupos." },
            { quoted: msg },
          );
        }

        // Verificar si ya hay una partida activa en este grupo
        if (tttPartidas.has(from)) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Ya hay una partida de Gato en curso en este grupo. Termínala antes de iniciar otra.",
            },
            { quoted: msg },
          );
        }

        const target = getTarget(msg, args);
        if (!target) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Etiqueta a un oponente para jugar al Gato.\n*Ejemplo:* /ttt @usuario",
            },
            { quoted: msg },
          );
        }
        if (target === sender) {
          return sock.sendMessage(
            from,
            { text: "❌ No puedes jugar contra ti mismo." },
            { quoted: msg },
          );
        }

        // Inicializamos el estado del juego
        // Tablero con posiciones del 1 al 9
        tttPartidas.set(from, {
          jugadorX: sender, // El retador juega con '❌' y empieza
          jugadorO: target, // El oponente juega con '⭕'
          turno: sender, // Turno actual
          tablero: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
        });

        const tableroVisual =
          `🎮 *JUEGO DEL GATO (TicTacToe)* 🎮\n\n` +
          `❌ *X (Retador):* @${senderNumber}\n` +
          `⭕ *O (Oponente):* @${target.split("@")[0]}\n\n` +
          `┌───┬───┬───┐\n` +
          `│ 1 │ 2 │ 3 │\n` +
          `├───┼───┼───┤\n` +
          `│ 4 │ 5 │ 6 │\n` +
          `├───┼───┼───┤\n` +
          `│ 7 │ 8 │ 9 │\n` +
          `└───┴───┴───┘\n\n` +
          `👉 Es turno de @${senderNumber}. Escribe un número del *1 al 9* para colocar tu ficha.`;

        await sock.sendMessage(
          from,
          {
            text: tableroVisual,
            mentions: [sender, target],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // PIEDRA, PAPEL O TIJERA
      if (command === "/ppt") {
        const opciones = ["piedra", "papel", "tijera"];
        const eleccionUsuario = args[0]?.toLowerCase();

        if (!opciones.includes(eleccionUsuario)) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Debes elegir una opción válida.\n\n*Uso:* /ppt [piedra | papel | tijera]\n*Ejemplo:* /ppt piedra",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const eleccionBot =
          opciones[Math.floor(Math.random() * opciones.length)];
        let resultado = "";

        if (eleccionUsuario === eleccionBot) {
          resultado = `🤝 ¡Empate! Ambos elegimos *${eleccionBot}*.`;
        } else if (
          (eleccionUsuario === "piedra" && eleccionBot === "tijera") ||
          (eleccionUsuario === "papel" && eleccionBot === "piedra") ||
          (eleccionUsuario === "tijera" && eleccionBot === "papel")
        ) {
          resultado = `🎉 ¡Felicidades @${senderNumber}, ganaste! Elegiste *${eleccionUsuario}* y yo elegí *${eleccionBot}*.`;
        } else {
          resultado = `🤖 ¡Gané yo! Elegí *${eleccionBot}* y tú *${eleccionUsuario}*. ¡Más suerte la próxima!`;
        }

        await sock.sendMessage(
          from,
          {
            text: `🎮 *PIEDRA, PAPEL O TIJERA*\n\n${resultado}`,
            mentions: [sender],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
      }

      // 3. Comando /trivia mejorado (con temporizador de 2minutos y múltiples respuestas válidas):
if (command === "/trivia") {
  if (triviasActivas.has(from)) {
    return sock.sendMessage(
      from,
      {
        text: "⚠️ Ya hay una trivia activa en este chat. ¡Responde antes de lanzar otra!",
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
  }

  const preguntasTrivia = [
    {
      pregunta: "¿Cuál es el lenguaje de programación en el que está construido este bot?",
      respuestas: ["javascript", "js"],
    },
    {
      pregunta: "¿En qué país se originó la serie de Karate Kid / Cobra Kai?",
      respuestas: ["estados unidos", "eeuu", "usa", "ee.uu"],
    },
    {
      pregunta: "¿Cuántos colores principales tiene el arcoíris?",
      respuestas: ["7", "siete"],
    },
    {
      pregunta: "¿Cuál es el planeta más grande de nuestro sistema solar?",
      respuestas: ["jupiter"],
    },
    {
      pregunta: "¿Quién es mi creador?",
      respuestas: ["sikaofc", "sika", "programador024"],
    },
    {
      pregunta: "¿Cómo se llama el dojo de Johnny Lawrence?",
      respuestas: ["cobra kai", "cobrakai"],
    },
    {
      pregunta: "¿Cómo se llama el dojo de Daniel LaRusso?",
      respuestas: ["miyagi do", "miyagi-do", "miyagido"],
    },
    {
      pregunta: "¿Cuál es el nombre del bot?",
      respuestas: ["cobrakaibot v1", "cobrakaibot", "cobra kai bot"],
    },
    {
      pregunta: "¿Cuál es el lema de Cobra Kai?",
      respuestas: ["strike first strike hard no mercy", "no mercy", "strike first"],
    },
    {
      pregunta: "¿Cuál es el nombre del Sensei de Cobra Kai?",
      respuestas: ["johnny lawrence", "john kreese", "terry silver"],
    },
    {
      pregunta: "¿Cuál es el nombre del Sensei de Miyagi-Do?",
      respuestas: ["daniel larusso", "daniel", "larusso"],
    },
    {
      pregunta: "¿Cuál es el dojo que fundó Johnny Lawrence tras salir de Cobra Kai?",
      respuestas: ["eagle fang", "colmillos de aguila", "colmillos de águila"],
    },
    {
      pregunta: "¿Quiénes son los protagonistas principales de Cobra Kai?",
      respuestas: ["johnny lawrence y daniel larusso", "johnny y daniel", "daniel y johnny"],
    },
    {
      pregunta: "¿Quiénes son los villanos principales de Cobra Kai?",
      respuestas: ["john kreese y terry silver", "kreese y silver", "terry silver y john kreese"],
    },
  ];

  const triviaAleatoria =
    preguntasTrivia[Math.floor(Math.random() * preguntasTrivia.length)];

  const timer = setTimeout(async () => {
    if (triviasActivas.has(from)) {
      triviasActivas.delete(from);
      try {
        await sock.sendMessage(from, {
          text: `⏰ *¡TIEMPO AGOTADO EN LA TRIVIA!*\n\nNadie acertó a tiempo.\n✅ *Respuesta:* *${triviaAleatoria.respuestas[0].toUpperCase()}*`,
          contextInfo: Marca_SikaOfc,
        });
      } catch (e) {
        console.error("[TRIVIA TIMEOUT]:", e.message);
      }
    }
  }, 120000); // 2 minutos

  triviasActivas.set(from, {
    respuestas: triviaAleatoria.respuestas,
    pregunta: triviaAleatoria.pregunta,
    timer,
  });

  const textoTrivia =
    `🧠 *TRIVIA DE GRUPO / CHAT* 🧠\n\n` +
    `❓ *Pregunta:* ${triviaAleatoria.pregunta}\n\n` +
    `⏱️ *Tienes 2 minutos.* ¡Escribe tu respuesta directamente en el chat!`;

  await sock.sendMessage(
    from,
    { text: textoTrivia, contextInfo: Marca_SikaOfc },
    { quoted: msg },
  );
  continue;
}

      // RETO MATEMÁTICO PRO
      if (command === "/math") {
        // Si ya hay un reto activo en este chat, avisamos
        if (mathActivos.has(from)) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Ya hay un reto matemático activo en este chat. ¡Resuélvelo antes de lanzar otro!",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const num1 = Math.floor(Math.random() * 50) + 1;
        const num2 = Math.floor(Math.random() * 50) + 1;

        let operacionStr = `${num1} + ${num2}`;
        let resultadoReal = num1 + num2;

        const tipoOp = Math.floor(Math.random() * 3);
        if (tipoOp === 1) {
          operacionStr = `${num1} - ${num2}`;
          resultadoReal = num1 - num2;
        } else if (tipoOp === 2) {
          const n1 = Math.floor(Math.random() * 12) + 1;
          const n2 = Math.floor(Math.random() * 12) + 1;
          operacionStr = `${n1} × ${n2}`;
          resultadoReal = n1 * n2;
        }

        // Creamos un temporizador de 60 segundos (1 minuto)
        const timer = setTimeout(async () => {
          if (mathActivos.has(from)) {
            mathActivos.delete(from);
            await sock.sendMessage(from, {
              text: `⏰ *¡TIEMPO AGOTADO!* \n\nNadie logró resolver el reto matemático a tiempo.\n\n🔢 *El resultado real era:* *${resultadoReal}*`,
              contextInfo: Marca_SikaOfc,
            });
          }
        }, 60000); // 60,000 ms = 1 minuto

        // Guardamos el reto activo
        mathActivos.set(from, {
          resultado: resultadoReal,
          timer: timer,
        });

        const textoMath =
          `🔢 *RETO MATEMÁTICO PRO* 🔢\n\n` +
          `Resuelve rápido la siguiente operación:\n` +
          `👉 *${operacionStr}* = ?\n\n` +
          `⏱️ *Tienes 1 minuto* para escribir el resultado directamente en el chat. ¡El primero que le atine gana!`;

        await sock.sendMessage(
          from,
          { text: textoMath, contextInfo: Marca_SikaOfc },
          { quoted: msg },
        );
        continue;
      }

      // TRAGAMONEDAS / SLOT
      if (command === "/slot") {
        const simbolos = ["🍒", "🍋", "🍊", "🍇", "🔔", "⭐", "💎", " 7️⃣"];
        const s1 = simbolos[Math.floor(Math.random() * simbolos.length)];
        const s2 = simbolos[Math.floor(Math.random() * simbolos.length)];
        const s3 = simbolos[Math.floor(Math.random() * simbolos.length)];

        let mensajeSlot = "";
        if (s1 === s2 && s2 === s3) {
          mensajeSlot = `🎉 ¡JACKPOT! ¡Has ganado el premio mayor de los dioses de CobraKai! 🏆`;
        } else if (s1 === s2 || s2 === s3 || s1 === s3) {
          mensajeSlot = `✨ ¡Casi lo logras! Tienes dos símbolos iguales, ¡inténtalo de nuevo!`;
        } else {
          mensajeSlot = `😢 Mala suerte, no hubo coincidencia. ¡Vuelve a tirar!`;
        }

        const respuestaSlot =
          `🎰 *TRAGAMONEDAS COBRAKAI* 🎰\n\n` +
          `┌──────────────┐\n` +
          `│  ${s1} │ ${s2} │ ${s3}  │\n` +
          `└──────────────┘\n\n` +
          `👤 *Jugador:* @${senderNumber}\n` +
          `${mensajeSlot}`;

        await sock.sendMessage(
          from,
          {
            text: respuestaSlot,
            mentions: [sender],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
      }

      // SISTEMA DE JUEGOS PRO COBRA KAI

      // COMANDO: /dojo (Elegir bando marcial)
      if (command === "/dojo") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const bando = args[0] ? args[0].toLowerCase() : "";
        if (bando !== "cobrakai" && bando !== "miyagido") {
          return sock.sendMessage(
            from,
            {
              text: "👊 *Elige tu camino marcial:*\n\n👉 Usa */dojo cobrakai* (Tang Soo Do: Ataque rápido, agresivo y patadas potentes 🦅)\n👉 Usa */dojo miyagido* (Goju Ryu: Defensa, equilibrio y contraataque ☯️)",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const dojoFinal = bando === "cobrakai" ? "Cobra Kai" : "Miyagi-Do";

        // Registrar o actualizar el dojo del usuario en la base de datos
        db.prepare(
          `
          INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, victorias, dojo) 
          VALUES (?, ?, ?, 0, 0, ?)
          ON CONFLICT(jid) DO UPDATE SET dojo = ?, nombre = ?
        `,
        ).run(sender, sender, pushName, dojoFinal, dojoFinal, pushName);

        if (dojoFinal === "Cobra Kai") {
          await sock.sendMessage(
            from,
            {
              text: "🦅 ¡Bienvenido a *Cobra Kai*! Recuerda nuestro lema:\n*STRIKE FIRST. STRIKE HARD. NO MERCY!* 👊🔥",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        } else {
          await sock.sendMessage(
            from,
            {
              text: "☯️ ¡Bienvenido a *Miyagi-Do*! Recuerda las enseñanzas del Sr. Miyagi:\n*El karate es solo para defensa. El equilibrio es la clave.* 🪵✨",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }
        continue;
      }

      // COMANDO: /entrenar (Entrenamiento diario para ganar puntos y disciplina)
      if (command === "/entrenar") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        // Asegurar que el usuario exista en la tabla de juegos_stats
        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(sender, sender, pushName);

        const puntosEntrenamiento = Math.floor(Math.random() * 10) + 5; // Entre 5 y 14 puntos
        db.prepare(
          "UPDATE juegos_stats SET puntos = puntos + ? WHERE jid = ?",
        ).run(puntosEntrenamiento, sender);

        const frasesEntreno = [
          `🪵 Golpeaste el tronco de madera en el patio del dojo sin piedad. ¡Has ganado +${puntosEntrenamiento} puntos de disciplina!`,
          `🔥 Practicaste katas bajo la lluvia y patadas con salto. ¡Has ganado +${puntosEntrenamiento} puntos de fuerza!`,
          `👊 Rompiste 3 tablas de madera de un solo golpe limpio. ¡Has ganado +${puntosEntrenamiento} puntos de técnica!`,
          `🌊 Realizaste el equilibrio sobre la tabla flotante del Sensei Miyagi. ¡Has ganado +${puntosEntrenamiento} puntos de concentración!`,
        ];
        const fraseAleatoria =
          frasesEntreno[Math.floor(Math.random() * frasesEntreno.length)];

        await sock.sendMessage(
          from,
          {
            text: `🥋 *¡ENTRENAMIENTO DURO!* 🥋\n\n@${senderNumber}\n${fraseAleatoria}`,
            mentions: [sender],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // COMANDO: /combate (Retar a un rival del grupo)
      if (command === "/combate") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const rival = getTarget(msg, args);
        if (!rival) {
          return sock.sendMessage(
            from,
            {
              text: "🥋 Debes etiquetar o mencionar a un rival del grupo para retarlo al All Valley. \n\n*Ejemplo:* /combate @usuario",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        if (rival === sender) {
          return sock.sendMessage(
            from,
            {
              text: "🐍 No puedes pelear contra ti mismo, ¡no seas como Johnny Lawrence en sus peores días!",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const rivalNumber = rival.split("@")[0].replace(/\D/g, "");

        // Asegurar que ambos jugadores existan en la tabla juegos_stats
        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(sender, sender, pushName);
        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(rival, rival, `Rival_${rivalNumber}`);

        const retador = db
          .prepare("SELECT * FROM juegos_stats WHERE jid = ?")
          .get(sender);
        const oponente = db
          .prepare("SELECT * FROM juegos_stats WHERE jid = ?")
          .get(rival);

        let retadorAtaque = Math.floor(Math.random() * 40) + 50; // Base 50-90
        let oponenteAtaque = Math.floor(Math.random() * 40) + 50;

        let logCombate = `🥋 *TORNEO DE ARTES MARCIALES DE ALL VALLEY* 🥋\n\n`;
        logCombate += `🥊 *@${senderNumber}* [${retador.dojo || "Ninguno"}]  VS  *@${rivalNumber}* [${oponente.dojo || "Ninguno"}]\n\n`;

        // Modificadores según estilo marcial de Cobra Kai vs Miyagi-Do
        if (retador.dojo === "Cobra Kai") {
          retadorAtaque += 8;
          logCombate += `🦅 *@${senderNumber}* aplica la doctrina del *Tang Soo Do*: ¡Ataque veloz con patadas voladoras agresivas! (+8 Ataque)\n`;
        } else if (retador.dojo === "Miyagi-Do") {
          oponenteAtaque -= 6;
          logCombate += `☯️ *@${senderNumber}* usa la técnica del *Goju Ryu*: Enfocado en defensa perfecta y esquive. (-6 Daño Rival)\n`;
        }

        if (oponente.dojo === "Cobra Kai") {
          oponenteAtaque += 8;
          logCombate += `🦅 *@${rivalNumber}* ruge con golpes directos de puño sin compasión. (+8 Ataque)\n`;
        } else if (oponente.dojo === "Miyagi-Do") {
          retadorAtaque -= 6;
          logCombate += `☯️ *@${rivalNumber}* encuentra su equilibrio interior barriendo el suelo con calma. (-6 Daño Rival)\n`;
        }

        logCombate += `\n⚡ *RESULTADO DEL COMBATE:*\n`;
        logCombate += `💥 Impacto de @${senderNumber}: \`${retadorAtaque} pts\`\n`;
        logCombate += `💥 Impacto de @${rivalNumber}: \`${oponenteAtaque} pts\`\n\n`;

        if (retadorAtaque > oponenteAtaque) {
          const puntosGanados = Math.floor(Math.random() * 15) + 10;
          db.prepare(
            "UPDATE juegos_stats SET puntos = puntos + ?, victorias = victorias + 1 WHERE jid = ?",
          ).run(puntosGanados, sender);
          db.prepare(
            "UPDATE juegos_stats SET puntos = MAX(0, puntos - 5) WHERE jid = ?",
          ).run(rival);

          logCombate += `🏆 ¡Ganador por decisión de los jueces: *@${senderNumber}*! 🔥\nSe lleva \`+${puntosGanados} puntos\` para el \`/top\`.`;
        } else if (oponenteAtaque > retadorAtaque) {
          const puntosGanados = Math.floor(Math.random() * 15) + 10;
          db.prepare(
            "UPDATE juegos_stats SET puntos = puntos + ?, victorias = victorias + 1 WHERE jid = ?",
          ).run(puntosGanados, rival);
          db.prepare(
            "UPDATE juegos_stats SET puntos = MAX(0, puntos - 5) WHERE jid = ?",
          ).run(sender);

          logCombate += `🏆 ¡El oponente *@${rivalNumber}* ejecutó un contraataque magistral y gana! 🔥\nSe lleva \`+${puntosGanados} puntos\` para el \`/top\`.`;
        } else {
          logCombate += `🤝 ¡Es un empate técnico! Ambos luchadores demostraron un respeto y nivel dignos del Sr. Miyagi y Sensei Lawrence. (0 puntos)`;
        }

        await sock.sendMessage(
          from,
          {
            text: logCombate,
            mentions: [sender, rival],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // COMANDO: /apostar (Duelo con apuesta de puntos entre dos rivales)
      if (command === "/apostar" || command === "/duelo") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const rival = getTarget(msg, args);
        const cantidadApostada = parseInt(args[1]) || 10;

        if (!rival) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Debes etiquetar a un oponente y definir los puntos a apostar.\n\n*Ejemplo:* `/apostar @usuario 15`",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }
        if (rival === sender) {
          return sock.sendMessage(
            from,
            {
              text: "❌ No puedes apostar contra ti mismo.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(sender, sender, pushName);
        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(rival, rival, `Rival`);

        const retadorData = db
          .prepare("SELECT puntos FROM juegos_stats WHERE jid = ?")
          .get(sender);
        const rivalData = db
          .prepare("SELECT puntos FROM juegos_stats WHERE jid = ?")
          .get(rival);

        if (retadorData.puntos < cantidadApostada) {
          return sock.sendMessage(
            from,
            {
              text: `❌ No tienes suficientes puntos para esta apuesta. Tus puntos actuales: \`${retadorData.puntos}\`.`,
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }
        if (rivalData.puntos < cantidadApostada) {
          return sock.sendMessage(
            from,
            {
              text: `❌ Tu oponente no tiene suficientes puntos en el ranking para igualar la apuesta de \`${cantidadApostada}\`.`,
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const rivalNumber = rival.split("@")[0].replace(/\D/g, "");
        let dadoRetador = Math.floor(Math.random() * 6) + 1;
        let dadoRival = Math.floor(Math.random() * 6) + 1;

        let textoApuesta = `⚔️ *DUELO CON APUESTA EN EL ALL VALLEY* ⚔️\n\n`;
        textoApuesta += `👤 @${senderNumber} apostó \`${cantidadApostada} pts\` contra @${rivalNumber}.\n\n`;
        textoApuesta += `🎲 Tirada de @${senderNumber}: *${dadoRetador}*\n`;
        textoApuesta += `🎲 Tirada de @${rivalNumber}: *${dadoRival}*\n\n`;

        if (dadoRetador > dadoRival) {
          db.prepare(
            "UPDATE juegos_stats SET puntos = puntos + ? WHERE jid = ?",
          ).run(cantidadApostada, sender);
          db.prepare(
            "UPDATE juegos_stats SET puntos = MAX(0, puntos - ?) WHERE jid = ?",
          ).run(cantidadApostada, rival);
          textoApuesta += `🏆 ¡Victoria para @${senderNumber}! Se lleva el botín de \`+${cantidadApostada} puntos\`.`;
        } else if (dadoRival > dadoRetador) {
          db.prepare(
            "UPDATE juegos_stats SET puntos = MAX(0, puntos - ?) WHERE jid = ?",
          ).run(cantidadApostada, sender);
          db.prepare(
            "UPDATE juegos_stats SET puntos = puntos + ? WHERE jid = ?",
          ).run(cantidadApostada, rival);
          textoApuesta += `🏆 ¡Victoria para @${rivalNumber}! Se defiende con éxito y gana \`+${cantidadApostada} puntos\`.`;
        } else {
          textoApuesta += `🤝 ¡Empate en los dados! Nadie pierde ni gana puntos en esta ronda de práctica.`;
        }

        await sock.sendMessage(
          from,
          {
            text: textoApuesta,
            mentions: [sender, rival],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // COMANDO: /mision (Evento aleatorio del dojo)
      if (command === "/mision" || command === "/evento") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(sender, sender, pushName);

        const recompensa = Math.floor(Math.random() * 15) + 10;
        db.prepare(
          "UPDATE juegos_stats SET puntos = puntos + ? WHERE jid = ?",
        ).run(recompensa, sender);

        const misiones = [
          `🚗 *Asalto al depósito de autos:* Entraste sigilosamente al depósito de los Larusso y pintaste el cartel de Cobra Kai. Ganaste +${recompensa} puntos de notoriedad.`,
          `🛹 *Carrera en el parque de diversiones:* Competiste en el skatepark contra rivales de otros dojos y saliste victorioso. Ganaste +${recompensa} puntos.`,
          `🍕 *Reunión secreta en el restaurante:* Ayudaste a planear la estrategia para el torneo distrital de karate. Ganaste +${recompensa} puntos de liderazgo.`,
          `🥋 *Exhibición en el centro comercial:* Hiciste una demostración perfecta de patadas de tornado frente a todo el público. Ganaste +${recompensa} puntos.`,
        ];

        const eventoAleatorio =
          misiones[Math.floor(Math.random() * misiones.length)];

        await sock.sendMessage(
          from,
          {
            text: `📜 *MISIÓN ESPECIAL DEL DOJO*\n\n@${senderNumber}\n${eventoAleatorio}`,
            mentions: [sender],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // TOPS DEL GRUPO
      if (command === "/top") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        // Obtener los mejores 10 jugadores ordenados por puntos de forma descendente
        const topJugadores = db
          .prepare(
            "SELECT nombre, jid, puntos, dojo FROM juegos_stats ORDER BY puntos DESC LIMIT 10",
          )
          .all();

        if (
          topJugadores.length === 0 ||
          topJugadores.every((j) => j.puntos === 0)
        ) {
          return sock.sendMessage(
            from,
            {
              text: "🥋 Todavía no hay registros de combates con puntos. ¡Usa */combate* o participa en los juegos para ser el primero en pelear!",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        let response = `🏆 *Clasificación General - Torneo de All Valley* 🏆\n\n`;
        const mencionesTop = [];

        topJugadores.forEach((jugador, index) => {
          let medalla =
            index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : "🥋";
          let dojoTag =
            jugador.dojo === "Cobra Kai"
              ? "🦅 (Cobra Kai)"
              : jugador.dojo === "Miyagi-Do"
                ? "☯️ (Miyagi-Do)"
                : "👤 (Sin Dojo)";
          let numUser = jugador.jid.split("@")[0];

          response += `${medalla} *${index + 1}. @${numUser}* ${dojoTag}\n   └─ Puntos: \`${jugador.puntos}\`\n`;
          mencionesTop.push(jugador.jid);
        });

        response += `\n⚡ *No Mercy.* Entrena duro y usa */dojo* para elegir tu bando y escalar en el ranking.`;

        await sock.sendMessage(
          from,
          {
            text: response,
            mentions: mencionesTop,
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // COMANDO: /retoraptor /sensei (Desafiar a un Sensei IA del All Valley)
      if (command === "/retoraptor" || command === "/sensei") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(sender, sender, pushName);

        const senseis = [
          {
            nombre: "Sensei John Kreese",
            poder: 65,
            desc: "Ataque agresivo sin piedad",
          },
          {
            nombre: "Sensei Terry Silver",
            poder: 70,
            desc: "Tácticas sucias y astutas",
          },
          {
            nombre: "Sensei Johnny Lawrence",
            poder: 60,
            desc: "Patadas de águila enfurecida",
          },
          {
            nombre: "Sensei Daniel LaRusso",
            poder: 68,
            desc: "Defensa de la grulla y contraataque",
          },
        ];

        const oponenteIA = senseis[Math.floor(Math.random() * senseis.length)];
        let fuerzaUsuario = Math.floor(Math.random() * 40) + 45; // Entre 45 y 85

        let logReto = `🦅 *¡DESAFÍO AL SENSEI DEL DOJO!* ☯️\n\n`;
        logReto += `👤 @${senderNumber} se enfrenta contra *${oponenteIA.nombre}* (${oponenteIA.desc}).\n\n`;
        logReto += `💥 Tu poder de combate: \`${fuerzaUsuario} pts\`\n`;
        logReto += `💥 Poder del Sensei: \`${oponenteIA.poder} pts\`\n\n`;

        if (fuerzaUsuario >= oponenteIA.poder) {
          const premio = 20;
          db.prepare(
            "UPDATE juegos_stats SET puntos = puntos + ?, victorias = victorias + 1 WHERE jid = ?",
          ).run(premio, sender);
          logReto += `🏆 ¡INCREÍBLE! Lograste superar al maestro en su propio terreno. ¡Has ganado +${premio} puntos para el \`/top\`! 🔥`;
        } else {
          logReto += `❌ ¡El Sensei te barrió las piernas sin piedad y te mandó a la lona! No obtienes puntos esta vez. ¡Vuelve a entrenar con\nel comando /entrenar ! 🐍`;
        }

        await sock.sendMessage(
          from,
          { text: logReto, mentions: [sender], contextInfo: Marca_SikaOfc },
          { quoted: msg },
        );
        continue;
      }


      // COMANDO: /navidad (Cuenta regresiva + Regalo diario estilo Cobra Kai)
      if (command === "/navidad" || command === "/posada") {
        const ahora = new Date();
        const anioActual = ahora.getFullYear();
        let fechaNavidad = new Date(anioActual, 11, 25, 0, 0, 0); // 25 de diciembre

        if (ahora.getMonth() === 11 && ahora.getDate() > 25) {
          fechaNavidad = new Date(anioActual + 1, 11, 25, 0, 0, 0);
        }

        const diffMs = fechaNavidad - ahora;
        const diasFaltantes = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
        const hoyStr = ahora.toISOString().slice(0, 10);

        // Asegurar que exista en juegos_stats
        db.prepare(
          `INSERT INTO juegos_stats (jid, usuario_id, nombre, puntos, dojo) VALUES (?, ?, ?, 0, 'Ninguno') ON CONFLICT(jid) DO NOTHING`,
        ).run(sender, sender, pushName);

        const yaReclamoHoy = db
          .prepare("SELECT 1 FROM navidad_reclamos WHERE jid = ? AND fecha = ?")
          .get(sender, hoyStr);

        let bloqueRegalo = "";
        if (!yaReclamoHoy) {
          db.prepare(
            "INSERT INTO navidad_reclamos (jid, fecha) VALUES (?, ?)",
          ).run(sender, hoyStr);

          const puntosRegalo = Math.floor(Math.random() * 16) + 10; // 10 a 25 puntos
          db.prepare(
            "UPDATE juegos_stats SET puntos = puntos + ? WHERE jid = ?",
          ).run(puntosRegalo, sender);

          const regalosCobraKai = [
            `🥋 Un Gi negro edición especial de invierno (+${puntosRegalo} pts)`,
            `🍺 Una caja de cervezas Coors Banquet del Sensei Lawrence (+${puntosRegalo} pts)`,
            `🦅 Una cinta negra bordada en oro del All Valley (+${puntosRegalo} pts)`,
            `☯️ Un bonsái navideño bendecido por el Sr. Miyagi (+${puntosRegalo} pts)`,
          ];
          const regaloObtenido =
            regalosCobraKai[Math.floor(Math.random() * regalosCobraKai.length)];

          bloqueRegalo =
            `🎁 *¡REGALO DEL DOJO DESBLOQUEADO!*\n` +
            `└─ Recibiste: *${regaloObtenido}*\n\n`;
        } else {
          bloqueRegalo =
            `⏳ *Regalo diario ya reclamado*\n` +
            `└─ Vuelve mañana por otro obsequio del Sensei.\n\n`;
        }

        const mensajeNavidad =
          `🎄 *ESPECIAL NAVIDEÑO - COBRA KAI DOJO* 🎄\n\n` +
          `🎅 *Estado:* ${diasFaltantes === 0 ? "¡HOY ES NAVIDAD! 🎉" : `Faltan *${diasFaltantes} días* para Navidad`}\n\n` +
          `${bloqueRegalo}` +
          `💬 _“En este dojo no hay piedad... ¡excepto en Nochebuena y en las posadas!”_ 🐍❄️`;

        await sock.sendMessage(
          from,
          {
            text: mensajeNavidad,
            mentions: [sender],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }

      // COMANDO: /intercambio (Amigo secreto aleatorio en grupos)
      if (command === "/intercambio") {
        if (!isGroup) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Este comando solo se puede usar en grupos.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const meta = await sock.groupMetadata(from);
        const botJidActual = getBotJid(sock);
        const botLidActual = getBotLid(sock);

        // Filtrar participantes excluyendo al bot y al usuario que ejecuta el comando
        const candidatos = meta.participants
          .map((p) => p.id)
          .filter(
            (id) =>
              id !== sender &&
              id !== botJidActual &&
              id !== botLidActual,
          );

        if (candidatos.length === 0) {
          return sock.sendMessage(
            from,
            {
              text: "❌ No hay suficientes miembros en el grupo para hacer el intercambio.",
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        }

        const elegido =
          candidatos[Math.floor(Math.random() * candidatos.length)];
        const elegidoNum = elegido.split("@")[0].replace(/\D/g, "");

        const textoIntercambio =
          `🎅 *INTERCAMBIO NAVIDEÑO DEL DOJO* 🎁\n\n` +
          `🎄 *@${senderNumber}*, el destino del All Valley ha hablado:\n` +
          `👉 Te toca darle regalo a: *@${elegidoNum}*\n\n` +
          `_¡Más te vale cumplir o te toca entrenar 500 lagartijas en la nieve!_ ❄️🥋`;

        await sock.sendMessage(
          from,
          {
            text: textoIntercambio,
            mentions: [sender, elegido],
            contextInfo: Marca_SikaOfc,
          },
          { quoted: msg },
        );
        continue;
      }



      // Menu APKS e IA
      if (command === "/appsyextra") {
        const { fechaReal, horaReal, pais, timeZone } = getFechaHoraPorNumero(
          sender,
          msg,
        );

        const usuarioBD = db
          .prepare("SELECT nombre_completo FROM usuarios WHERE jid = ?")
          .get(sender);
        const nombreParaLog = usuarioBD
          ? usuarioBD.nombre_completo
          : pushName || "Usuario";

        console.log(
          `[MENU4] Usuario:${nombreParaLog} |País:${pais} |Zona:${timeZone} |Hora:${horaReal}`,
        );

        const response =
          `╭─── ⟨ *APKS & EXTRAS* ⟩ ───╮\n` +
          `│ 🤖 *Bot:* CobraKai Bot V1\n` +
          `│ 👑 *Creador:* SikaOfc\n` +
          `│ 📅 ${fechaReal} │ 🕒 ${horaReal}\n` +
          `│ 🌎 *País:* ${pais} (${isGroup ? "👥 Grupo" : "👤 Privado"})\n` +
          `│ ⌨️ *Prefijo:* [ / ] *(acepta . # !)*\n` +
          `│ 👤 *User:* @${senderNumber}\n` +
          `╰────────────────────────╯\n\n` +
          `¡Bienvenido al arsenal tecnológico, *${nombreParaLog}*! Herramientas de edición y multimedia. 📱🤖\n` +
          `⚠️ *Aviso:* Los comandos con [🔒] requieren un registro previo usando */reg*.\n\n` +
          `╭━━━ 🛠️ *UTILIDADES PROPIAS* ━━━╮\n` +
          `┃ 📲 /base64pro - Base64 Pro Coder [🔒]\n` +
          `┗ 📲 /sikadojoweb - Apk de mi web [🔒]\n\n` +
          `╭━━━ 🌐 *MULTIMEDIA & IA* ━━━╮\n` +
          `┃ 🏮 /img <texto> - Buscar imagen [🔒]\n` +
          `┃ 🏮 /play <text>-Descargar music[🔒]\n` +
          `┃ 🏮 /ytmp4 <text>-Descargar video[🔒]\n` +
          `┃ 🏮 /search <text>-Búsqueda web[🔒]\n` +
          `┃ 🏮 /aisticker - Crear sticker de foto [🔒]\n` +
          `┃ 🏮 /toimg - Sticker a imagen [🔒]\n` +
          `┗ 🏮 /s <texto> - Texto a sticker Pro [🔒]\n\n` +
          `> *¡Strike First. Strike Hard. No Mercy!* 🦅`;

        await sock.sendMessage(
          from,
          {
            image: { url: "./img/cobrakai_menu4.png" },
            caption: response,
            mentions: [sender],
          },
          { quoted: msg },
        );

        await sock.sendMessage(from, {
          text: "📌 *Canal Oficial de Telegram*",
          contextInfo: MarcaCanal_SikaOfc,
        });
      }

      if (command === "/img") {
  const query = normalizedBody.replace(/^\/img/i, "").trim();

  if (!query) {
    await sock.sendMessage(
      from,
      {
        text: "❌ Debes escribir lo que deseas buscar.\n\n*Ejemplo:* /img auto azul",
      },
      { quoted: msg },
    );
    continue;
  }

  const estadoLimite = verificarYConsumirLimiteDiario(sender);
  if (!estadoLimite.permitido) {
    await sock.sendMessage(
      from,
      {
        text: `⏳ *Límite diario alcanzado*\n\nHas usado *${estadoLimite.usado}/${estadoLimite.limite}* comandos de búsqueda/descarga hoy. Vuelve a intentarlo mañana para cuidar las cuotas gratuitas del bot.`,
        mentions: [sender],
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
    continue;
  }

  const msgEspera = await sock.sendMessage(
    from,
    { text: `🔍 Buscando imagen para: *${query}*...` },
    { quoted: msg },
  );

  try {
    const resultadoImg = await buscarImagen(query);

if (!resultadoImg || !resultadoImg.url) {
  await sock.sendMessage(
    from,
    { text: "❌ No se encontraron imágenes para esa búsqueda." },
    { quoted: msg },
  );
  continue;
}

const imageBuffer = await descargarImagenBuffer(resultadoImg.url);

    if (!imageBuffer) {
      await sock.sendMessage(
        from,
        { text: "❌ No se pudo descargar la imagen seleccionada." },
        { quoted: msg },
      );
      continue;
    }

    const lineaVip =
  resultadoImg.modo === "vip"
    ? "💎 _Función VIP activada_"
    : "💎 _Solicitar desbloqueo Vip con:\n/comando creador o /vip_";

const sentMsg = await sock.sendMessage(
  from,
  {
    image: imageBuffer,
    caption:
      `🖼️ Resultado para: *${query}*\n` +
      `📊 Uso hoy: *${estadoLimite.usado}/${estadoLimite.limite}*\n` +
      `${lineaVip}`,
  },
  { quoted: msg }
);

    await sock.sendMessage(from, {
      react: { text: "⭐", key: sentMsg.key },
    });
  } catch (err) {
    console.error("Error en comando /img:", err);
    await sock.sendMessage(
      from,
      { text: "❌ No se pudo enviar la imagen." },
      { quoted: msg },
    );
  } finally {
    try {
      if (msgEspera?.key) {
        await sock.sendMessage(from, { delete: msgEspera.key });
      }
    } catch {}
  }
}

if (command === "/play") {
  const query = normalizedBody.replace(/^\/play/i, "").trim();

  if (!query) {
    await sock.sendMessage(
      from,
      {
        text: "❌ Debes escribir el nombre de la canción.\n\n*Ejemplo:* /play dueles jesse y joy",
      },
      { quoted: msg },
    );
    continue;
  }

  const estadoLimite = verificarYConsumirLimiteDiario(sender);
  if (!estadoLimite.permitido) {
    await sock.sendMessage(
      from,
      {
        text: `⏳ *Límite diario alcanzado*\n\nHas usado *${estadoLimite.usado}/${estadoLimite.limite}* comandos de búsqueda/descarga hoy. Vuelve a intentarlo mañana para cuidar las cuotas gratuitas del bot.`,
        mentions: [sender],
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
    continue;
  }

  const msgEspera = await sock.sendMessage(
    from,
    { text: `🔍 Buscando y descargando audio: *${query}*...` },
    { quoted: msg },
  );

  const tempId = `audio_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const tempTemplate = path.join(process.cwd(), `${tempId}.%(ext)s`);
  const tempFilePath = path.join(process.cwd(), `${tempId}.mp3`);
  const ffmpegPath = "/data/data/com.termux/files/usr/bin/ffmpeg";
  const tieneFfmpegTermux = fs.existsSync(ffmpegPath);

  try {
    const searchResult = await yts(query);
    const video = searchResult.videos?.[0];

    if (!video) {
      await sock.sendMessage(
        from,
        { text: `❌ No se encontraron resultados para: *${query}*` },
        { quoted: msg },
      );
      continue;
    }

    let thumbnailBuffer = null;
    if (video.thumbnail) {
      try {
        thumbnailBuffer = await descargarImagenBuffer(video.thumbnail);
      } catch (e) {
        console.error(
          "No se pudo descargar la miniatura de YouTube:",
          e.message,
        );
      }
    }

    const textoDetalles =
      `🎵 *INFORMACIÓN DE LA CANCIÓN* 🎵\n\n` +
      `📌 *Título:* ${video.title}\n` +
      `📅 *Fecha de subida:* ${video.ago || "No disponible"}\n` +
      `⏱️ *Duración:* ${video.timestamp}\n` +
      `👁️ *Vistas:* ${video.views ? video.views.toLocaleString() : "Desconocido"}\n` +
      `🔗 *URL:* ${video.url}\n\n` +
      `_Enviando archivo de audio, por favor espera..._`;

    if (thumbnailBuffer) {
      await sock.sendMessage(
        from,
        {
          image: thumbnailBuffer,
          caption: textoDetalles,
          contextInfo: Marca_SikaOfc,
        },
        { quoted: msg },
      );
    } else {
      await sock.sendMessage(
        from,
        {
          text: textoDetalles,
          contextInfo: Marca_SikaOfc,
        },
        { quoted: msg },
      );
    }

    const clientesIntento = [
      "youtube:player_client=android_vr,web",
      "youtube:player_client=android,web_safari",
      null,
    ];

    let descargado = false;
    let ultimoError = null;
    const { execSync } = await import("child_process");

    for (const extractorArg of clientesIntento) {
      try {
        const optsExec = {
          extractAudio: true,
          audioFormat: "mp3",
          audioQuality: "192k",
          output: tempTemplate,
          noCacheDir: true,
          quiet: true,
          ...(tieneFfmpegTermux ? { ffmpegLocation: ffmpegPath } : {}),
          ...(extractorArg ? { extractorArgs: extractorArg } : {}),
        };

        await ytdlpExec(video.url, optsExec);
        if (fs.existsSync(tempFilePath)) {
          descargado = true;
          break;
        }
      } catch (errExec) {
        ultimoError = errExec;
        console.log(
          `[AVISO] /play fallo con ytdlp-exec (${extractorArg || "default"}), probando respaldo CLI...`,
        );

        try {
          const ffmpegFlag = tieneFfmpegTermux
            ? ` --ffmpeg-location "${ffmpegPath}"`
            : "";
          const clientFlag = extractorArg
            ? ` --extractor-args "${extractorArg}"`
            : "";
          const cmd = `yt-dlp "${video.url}" --extract-audio --audio-format mp3 --audio-quality 192k${ffmpegFlag}${clientFlag} --output "${tempTemplate}" --no-cache-dir`;

          execSync(cmd, { stdio: "inherit" });
          if (fs.existsSync(tempFilePath)) {
            descargado = true;
            break;
          }
        } catch (errCli) {
          ultimoError = errCli;
        }
      }
    }

    if (!descargado || !fs.existsSync(tempFilePath)) {
      throw ultimoError || new Error("No se generó el archivo MP3.");
    }

    const audioBuffer = fs.readFileSync(tempFilePath);

    await sock.sendMessage(
      from,
      {
        audio: audioBuffer,
        mimetype: "audio/mpeg",
        fileName: `${video.title}.mp3`,
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
  } catch (error) {
    console.error("Error detallado en /play:", error);

    let mensajeUsuario = "❌ No se pudo descargar la canción solicitada.";
    const errString = String(error);

    if (errString.includes("Sign in to confirm your age")) {
      mensajeUsuario =
        "⚠️ La canción encontrada tiene restricción de edad en YouTube y no se puede descargar.";
    } else if (errString.includes("Video unavailable")) {
      mensajeUsuario = "⚠️ La canción no está disponible en YouTube.";
    } else if (errString.includes("403")) {
      mensajeUsuario =
        "⚠️ YouTube bloqueó la descarga del audio (HTTP 403) en esta red/video. Intenta con otro resultado o revisa `yt-dlp` / JS runtime en Termux.";
    }

    await sock.sendMessage(
      from,
      { text: mensajeUsuario },
      { quoted: msg },
    );
  } finally {
    try {
      const archivosTemp = fs
        .readdirSync(process.cwd())
        .filter((f) => f.startsWith(tempId));
      for (const archivo of archivosTemp) {
        fs.unlinkSync(path.join(process.cwd(), archivo));
      }
    } catch (e) {
      console.error("Error limpiando archivos temporales:", e);
    }

    try {
      if (msgEspera?.key) {
        await sock.sendMessage(from, { delete: msgEspera.key });
      }
    } catch {}
  }
}

     if (command === "/ytmp4") {
  const query = normalizedBody.replace(/^\/ytmp4/i, "").trim();

  if (!query) {
    await sock.sendMessage(
      from,
      {
        text: "❌ Debes escribir el nombre del video después de /ytmp4.\n\n*Ejemplo:* /ytmp4 cobra kai trailer español",
      },
      { quoted: msg },
    );
    continue;
  }

  const estadoLimite = verificarYConsumirLimiteDiario(sender);
  if (!estadoLimite.permitido) {
    await sock.sendMessage(
      from,
      {
        text: `⏳ *Límite diario alcanzado*\n\nHas usado *${estadoLimite.usado}/${estadoLimite.limite}* comandos de búsqueda/descarga hoy. Vuelve a intentarlo mañana para cuidar las cuotas gratuitas del bot.`,
        mentions: [sender],
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
    continue;
  }

  const msgEspera = await sock.sendMessage(
    from,
    { text: `🔍 Buscando y descargando el video: *${query}*...` },
    { quoted: msg },
  );

  const tempId = `video_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const tempFilePath = path.join(process.cwd(), `${tempId}.mp4`);

  try {
    const searchResult = await yts(query);
    const video = searchResult.videos?.[0];

    if (!video) {
      await sock.sendMessage(
        from,
        { text: `❌ No se encontraron videos para: *${query}*` },
        { quoted: msg },
      );
      continue;
    }

    let thumbnailBuffer = null;
    if (video.thumbnail) {
      try {
        thumbnailBuffer = await descargarImagenBuffer(video.thumbnail);
      } catch (e) {
        console.error(
          "No se pudo descargar la miniatura del video:",
          e.message,
        );
      }
    }

    const textoDetalles =
      `🎥 *INFORMACIÓN DEL VIDEO* 🎥\n\n` +
      `📌 *Título:* ${video.title}\n` +
      `📅 *Fecha de subida:* ${video.ago || "No disponible"}\n` +
      `⏱️ *Duración:* ${video.timestamp}\n` +
      `👁️ *Vistas:* ${video.views ? video.views.toLocaleString() : "Desconocido"}\n` +
      `🔗 *URL:* ${video.url}\n\n` +
      `_Descargando y enviando archivo de video, por favor espera..._`;

    if (thumbnailBuffer) {
      await sock.sendMessage(
        from,
        {
          image: thumbnailBuffer,
          caption: textoDetalles,
          contextInfo: Marca_SikaOfc,
        },
        { quoted: msg },
      );
    } else {
      await sock.sendMessage(
        from,
        {
          text: textoDetalles,
          contextInfo: Marca_SikaOfc,
        },
        { quoted: msg },
      );
    }

    try {
      await ytdlpExec(video.url, {
        format:
          "bestvideo[vcodec^=avc1][height<=720]+bestaudio[acodec^=mp4a]/bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        recodeVideo: "mp4",
        output: tempFilePath,
        noCacheDir: true,
        quiet: true,
      });
    } catch (errExec) {
      console.log(
        "[AVISO] ytdlp-exec falló, intentando respaldo con comando global del sistema...",
      );
      const { execSync } = await import("child_process");
      execSync(
        `yt-dlp "${video.url}" -f "bestvideo[vcodec^=avc1][height<=720]+bestaudio[acodec^=mp4a]/bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best" --recode-video mp4 --output "${tempFilePath}" --no-cache-dir --quiet`,
        { stdio: "inherit" },
      );
    }

    if (!fs.existsSync(tempFilePath)) {
      throw new Error("No se generó el archivo de video MP4.");
    }

    const videoBuffer = fs.readFileSync(tempFilePath);

    await sock.sendMessage(
      from,
      {
        video: videoBuffer,
        mimetype: "video/mp4",
        caption: `🎥 *${video.title}*`,
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
  } catch (error) {
    console.error("Error detallado en /ytmp4:", error);

    let mensajeUsuario =
      "❌ Ocurrió un error al procesar y descargar el video.";
    const errString = String(error);

    if (errString.includes("Sign in to confirm your age")) {
      mensajeUsuario =
        "⚠️ El video encontrado tiene restricción de edad en YouTube y no se puede descargar.";
    } else if (errString.includes("Video unavailable")) {
      mensajeUsuario =
        "⚠️ El video solicitado no está disponible en YouTube.";
    }

    await sock.sendMessage(
      from,
      { text: mensajeUsuario },
      { quoted: msg },
    );
  } finally {
    setTimeout(() => {
      try {
        if (fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
      } catch (e) {
        console.error("Error eliminando video temporal:", e);
      }
    }, 5000);

    try {
      if (msgEspera?.key) {
        await sock.sendMessage(from, { delete: msgEspera.key });
      }
    } catch {}
  }
}

      if (command === "/search") {
  const query = normalizedBody.replace(/^\/search/i, "").trim();

  if (!query) {
    await sock.sendMessage(
      from,
      {
        text: "❌ Debes escribir un texto después de /search.\n\n*Ejemplo:* /search CKan",
      },
      { quoted: msg },
    );
    continue;
  }

  const estadoLimite = verificarYConsumirLimiteDiario(sender);
  if (!estadoLimite.permitido) {
    await sock.sendMessage(
      from,
      {
        text: `⏳ *Límite diario alcanzado*\n\nHas usado *${estadoLimite.usado}/${estadoLimite.limite}* comandos de búsqueda/descarga hoy. Vuelve a intentarlo mañana para cuidar las cuotas gratuitas del bot.`,
        mentions: [sender],
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );
    continue;
  }

  const msgEspera = await sock.sendMessage(
    from,
    { text: `🔍 Buscando información sobre: *${query}*...` },
    { quoted: msg },
  );

  try {
    const resultadoSearch = await buscarEnGoogle(query);
    const lineaVipSearch =
      resultadoSearch.modo === "vip"
        ? "💎 _Función VIP activada_"
        : "💎 _Solicitar desbloqueo Vip con:\n/comando creador o /vip_";

    const sentMsg = await sock.sendMessage(
      from,
      {
        text:
          `${resultadoSearch.texto}\n\n` +
          `📊 _Uso hoy: ${estadoLimite.usado}/${estadoLimite.limite}_\n` +
          `${lineaVipSearch}`,
        linkPreview: false,
        contextInfo: Marca_SikaOfc,
      },
      { quoted: msg },
    );

    await sock.sendMessage(from, {
      react: { text: "👍", key: sentMsg.key },
    });
  } catch (error) {
    console.error("Error en comando /search:", error);
    await sock.sendMessage(
      from,
      { text: "❌ Ocurrió un error al realizar la búsqueda." },
      { quoted: msg },
    );
  } finally {
    try {
      if (msgEspera?.key) {
        await sock.sendMessage(from, { delete: msgEspera.key });
      }
    } catch {}
  }
}
      if (command.startsWith("/aisticker")) {
        const contextInfo = msg.message?.extendedTextMessage?.contextInfo;
        const quotedMsg = contextInfo?.quotedMessage;

        const directImage = msg.message?.imageMessage;
        const quotedImage =
          quotedMsg?.imageMessage ||
          quotedMsg?.viewOnceMessage?.message?.imageMessage ||
          quotedMsg?.viewOnceMessageV2?.message?.imageMessage;

        if (!directImage && !quotedImage) {
          await sock.sendMessage(
            from,
            {
              text: "⚠️ Debes enviar una imagen con el comando /aisticker o responder a una imagen existente.",
            },
            { quoted: msg },
          );
          continue;
        }

        const msgEspera = await sock.sendMessage(
          from,
          { text: "⏳ Creando tu sticker, por favor espera..." },
          { quoted: msg },
        );

        const tempId = `stk_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
        const tempInputPath = path.join(process.cwd(), `${tempId}_in.png`);
        const tempWebpPath = path.join(process.cwd(), `${tempId}.webp`);

        try {
          let targetMsg;

          if (directImage) {
            targetMsg = msg;
          } else {
            targetMsg = {
              key: {
                remoteJid: from,
                id: contextInfo.stanzaId,
                participant: contextInfo.participant || sender,
              },
              message: quotedMsg,
            };
          }

          const buffer = await downloadMediaMessage(
            targetMsg,
            "buffer",
            {},
            { logger: pino({ level: "silent" }) },
          );

          if (!buffer) {
            throw new Error("No se pudo obtener el buffer de la imagen.");
          }

          fs.writeFileSync(tempInputPath, buffer);

          const { execSync } = await import("child_process");
          execSync(
            `ffmpeg -y -i "${tempInputPath}" -vcodec libwebp -filter_complex "[0:v]scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#FFFFFF[v]" -map "[v]" -lossless 0 -qscale:v 80 "${tempWebpPath}"`,
            { stdio: "ignore" },
          );

          if (!fs.existsSync(tempWebpPath)) {
            throw new Error("No se pudo generar el archivo WebP con ffmpeg.");
          }

          const finalStickerBuffer = fs.readFileSync(tempWebpPath);

          // 1. Enviamos el sticker
          const sentMsg = await sock.sendMessage(
            from,
            { sticker: finalStickerBuffer },
            { quoted: msg },
          );

          await sock.sendMessage(from, {
            react: { text: "⭐", key: sentMsg.key },
          });

          // 2. Enviamos el mensaje on la info del paquete y autor
          const infoStickerTexto =
            `┌─── 🦅 *INFO DEL STICKER* 🦅 ───┐\n` +
            `│\n` +
            `├  📦 *Paquete:* CobraKaiBot\n` +
            `├  👤 *Creador:* SikaOfc\n` +
            `├  🔥 *Estilo:* No Mercy\n` +
            `│\n` +
            `└─────────────────────────┘\n\n` +
            `_¡Sticker generado con éxito para @${senderNumber}!_ 🥋`;

          await sock.sendMessage(
            from,
            {
              text: infoStickerTexto,
              mentions: [sender],
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        } catch (error) {
          console.error("Error al generar sticker:", error);
          await sock.sendMessage(
            from,
            { text: "❌ Ocurrió un error al convertir la imagen en sticker." },
            { quoted: msg },
          );
        } finally {
          try {
            if (fs.existsSync(tempInputPath)) fs.unlinkSync(tempInputPath);
            if (fs.existsSync(tempWebpPath)) fs.unlinkSync(tempWebpPath);
           if (msgEspera?.key) {
           await sock.sendMessage(from, { delete: msgEspera.key });
}
          } catch {}
        }
      }

      if (command === "/toimg") {
        const isQuotedSticker =
          msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
            ?.stickerMessage;
        if (!isQuotedSticker) {
          await sock.sendMessage(
            from,
            {
              text: "⚠️ Responde a un sticker estático con /toimg para convertirlo en imagen.",
            },
            { quoted: msg },
          );
          continue;
        }

        try {
          const targetMsg = {
            message: msg.message.extendedTextMessage.contextInfo.quotedMessage,
          };
          const buffer = await downloadMediaMessage(
            targetMsg,
            "buffer",
            {},
            { logger: pino({ level: "silent" }) },
          );
          await sock.sendMessage(
            from,
            {
              image: buffer,
              caption:
                "🖼️ Aquí tienes tu sticker convertido a imagen\n creada por CobraKaiBot🤖",
            },
            { quoted: msg },
          );
        } catch (e) {
          await sock.sendMessage(
            from,
            { text: "❌ No se pudo convertir el sticker." },
            { quoted: msg },
          );
        }
      }

      if (command === "/s" || command === "/attp") {
        const textoSticker = args.join(" ").trim();

        if (!textoSticker) {
          return sock.sendMessage(
            from,
            {
              text: "⚠️ Debes escribir un texto después del comando.\n\n*Ejemplo:* /s Hola Mundo",
            },
            { quoted: msg },
          );
        }

        const msgEspera = await sock.sendMessage(
          from,
          { text: "⏳ Generando tu sticker Pro con fuente personalizada..." },
          { quoted: msg },
        );

        const tempId = `stk_txt_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
        const tempPngPath = path.join(process.cwd(), `${tempId}.png`);
        const tempWebpPath = path.join(process.cwd(), `${tempId}.webp`);

        try {
          const JimpModule = await import("jimp");
          const Jimp = JimpModule.default || JimpModule;

          const width = 512;
          const height = 512;

          const image = await new Promise((resolve, reject) => {
            new Jimp(width, height, 0x00000000, (err, img) => {
              if (err) reject(err);
              else resolve(img);
            });
          });

          const tieneCaracteresEspeciales = /[^\w\s]/i.test(textoSticker);
          let customFontWhite, customFontBlack;

          if (tieneCaracteresEspeciales) {
            customFontWhite = await Jimp.loadFont(Jimp.FONT_SANS_64_WHITE);
            customFontBlack = await Jimp.loadFont(Jimp.FONT_SANS_64_BLACK);
          } else {
            try {
              const fontPath = path.join(
                process.cwd(),
                "fonts",
                "CobraKait_font.fnt",
              );
              customFontWhite = await Jimp.loadFont(fontPath);
              customFontBlack = customFontWhite;
            } catch (e) {
              customFontWhite = await Jimp.loadFont(Jimp.FONT_SANS_64_WHITE);
              customFontBlack = await Jimp.loadFont(Jimp.FONT_SANS_64_BLACK);
            }
          }

          function wrapText(text, maxCharsPerLine = 16) {
            const words = text.split(" ");
            let lines = [];
            let currentLine = "";

            for (let word of words) {
              if (word.length > maxCharsPerLine) {
                if (currentLine) {
                  lines.push(currentLine.trim());
                  currentLine = "";
                }
                for (let i = 0; i < word.length; i += maxCharsPerLine) {
                  lines.push(word.substring(i, i + maxCharsPerLine));
                }
                continue;
              }

              const testLine = currentLine ? currentLine + " " + word : word;
              if (testLine.length <= maxCharsPerLine) {
                currentLine = testLine;
              } else {
                lines.push(currentLine.trim());
                currentLine = word;
              }
            }
            if (currentLine) {
              lines.push(currentLine.trim());
            }
            return lines.join("\n");
          }

          const finalText = wrapText(textoSticker, 16);
          const maxWidth = 450;

          for (let dx = -4; dx <= 4; dx += 4) {
            for (let dy = -4; dy <= 4; dy += 4) {
              if (dx === 0 && dy === 0) continue;
              image.print(
                customFontBlack,
                31 + dx,
                31 + dy,
                {
                  text: finalText,
                  alignmentX: Jimp.HORIZONTAL_ALIGN_CENTER,
                  alignmentY: Jimp.VERTICAL_ALIGN_MIDDLE,
                },
                maxWidth,
                height - 62,
              );
            }
          }

          const textLayer = await new Promise((resolve, reject) => {
            new Jimp(width, height, 0x00000000, (err, img) => {
              if (err) reject(err);
              else resolve(img);
            });
          });

          textLayer.print(
            customFontWhite,
            31,
            31,
            {
              text: finalText,
              alignmentX: Jimp.HORIZONTAL_ALIGN_CENTER,
              alignmentY: Jimp.VERTICAL_ALIGN_MIDDLE,
            },
            maxWidth,
            height - 62,
          );

          textLayer.scan(0, 0, width, height, function (x, y, idx) {
            const alpha = this.bitmap.data[idx + 3];
            if (alpha > 10) {
              const ratio = y / height;
              this.bitmap.data[idx] = 255 * (1 - ratio) + 80 * ratio;
              this.bitmap.data[idx + 1] = 50 + ratio * 100;
              this.bitmap.data[idx + 2] = 255;
              this.bitmap.data[idx + 3] = 255;
            }
          });

          image.composite(textLayer, 0, 0);
          await image.writeAsync(tempPngPath);

          const { execSync } = await import("child_process");
          execSync(
            `ffmpeg -y -i "${tempPngPath}" -vcodec libwebp -lossless 1 -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000" "${tempWebpPath}"`,
            { stdio: "ignore" },
          );

          if (!fs.existsSync(tempWebpPath)) {
            throw new Error(
              "No se pudo generar el archivo WebP de texto con ffmpeg.",
            );
          }

          const finalStickerBuffer = fs.readFileSync(tempWebpPath);

          // Enviamos el sticker de texto
          const sentMsg = await sock.sendMessage(
            from,
            { sticker: finalStickerBuffer },
            { quoted: msg },
          );

          await sock.sendMessage(from, {
            react: { text: "🎨", key: sentMsg.key },
          });

          // Enviamos el mensaje con la info del paquete y autor
          const infoStickerTexto =
            `┌─ 🐍 *INFO DE STICKER PRO* 🐍 ─┐\n` +
            `│\n` +
            `├  ✍️ *Texto:* ${textoSticker}\n` +
            `├  📦 *Paquete:* CobraKaiBot\n` +
            `├  👤 *Creador:* SikaOfc\n` +
            `│\n` +
            `└─────────────────────────┘\n\n` +
            `_¡Strike First. Strike Hard. No Mercy!_ 🦅`;

          await sock.sendMessage(
            from,
            {
              text: infoStickerTexto,
              mentions: [sender],
              contextInfo: Marca_SikaOfc,
            },
            { quoted: msg },
          );
        } catch (error) {
          console.error(
            "Error en comando /s o /attp con fuente personalizada:",
            error,
          );
          await sock.sendMessage(
            from,
            { text: "❌ Ocurrió un error al cargar la fuente personalizada." },
            { quoted: msg },
          );
        } finally {
          try {
            if (fs.existsSync(tempPngPath)) fs.unlinkSync(tempPngPath);
            if (fs.existsSync(tempWebpPath)) fs.unlinkSync(tempWebpPath);
            if (msgEspera?.key) {
            await sock.sendMessage(from, { delete: msgEspera.key });
         }
          } catch (e) {}
        }
      }

      const comandosAPKs = [
        "/base64pro",
        "/sikadojoweb",
      ];

      if (comandosAPKs.includes(command)) {
        const urlGist = Buffer.from(global.urlGistB64, "base64").toString(
          "utf-8",
        );

        const mapaComandos = {
          "/base64pro": "base64pro",
          "/sikadojoweb": "sikadojoweb",
        };

        try {
          const res = await fetch(urlGist);
          if (!res.ok) {
            throw new Error(
              `Error al consultar el servidor Gist (HTTP ${res.status})`,
            );
          }

          const appsConfig = await res.json();
          const claveApp = mapaComandos[command];
          const appData = appsConfig[claveApp];

          if (appData) {
            const respuesta =
              `📱 *${appData.nombre}*\n\n` +
              `📝 *Descripción:*\n${appData.descripcion}\n\n` +
              `🔗 *Enlace de Descarga:*\n${appData.url}`;

            await sock.sendMessage(
              from,
              { text: respuesta, contextInfo: Marca_SikaOfc },
              { quoted: msg },
            );
          } else {
            await sock.sendMessage(
              from,
              { text: "⚠️ No se encontró la información para este comando." },
              { quoted: msg },
            );
          }
        } catch (error) {
          console.error("Error al obtener la configuración de apps:", error);
          await sock.sendMessage(
            from,
            {
              text: "❌ Ocurrió un error al obtener los enlaces desde el servidor.",
            },
            { quoted: msg },
          );
        }
      }

if (!trimmedBody.startsWith("/")) {
  let permitirChatAuto = true;

  if (isGroup) {
    const confAuto = db
      .prepare("SELECT chat_auto FROM grupos_config WHERE jid = ?")
      .get(from);
    permitirChatAuto = confAuto?.chat_auto === 1;
  }

  if (permitirChatAuto) {
    const textoLimpio = trimmedBody
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();

   const botJidAuto = getBotJid(sock);
const botNum = botJidAuto ? botJidAuto.split("@")[0] : "";
const mencionados =
  msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
const etiquetaAlBot = botNum
  ? mencionados.some((jid) => jid.includes(botNum))
  : false;

    // Requiere mencionar al bot por nombre o etiquetarlo
    const invocaAlBot =
      etiquetaAlBot ||
      /\b(bot|cobra\s*kai|cobrakaibot|sika)\b/i.test(textoLimpio);

    if (invocaAlBot) {
      const claveCooldown = `${from}_${sender}`;
      const ultimoUso = cooldownChatAuto.get(claveCooldown) || 0;
      const ahora = Date.now();

      if (ahora - ultimoUso >= 12000) {
        const esHola = /\b(hola|ola|buenas|hello)\b/i.test(textoLimpio);
        const esGracias =
          /\b(gracias|grx|ty|thank you|thanks|arigato)\b/i.test(textoLimpio);
        const esAdios = /\b(adios|bye|chao)\b/i.test(textoLimpio);

        if (esHola) {
          cooldownChatAuto.set(claveCooldown, ahora);
          const textoHola = `┌─  *¡OSS, BIENVENIDO AL DOJO!*  ─┐
│
├  🥋 ¡Saludos, @${senderNumber}!
├  🦅 Soy *CobraKaiBot V1*
│
├───  *FILOSOFÍA DEL DOJO*  ───
│
├  🔥 *Strike First. Strike Hard.*
│  *No Mercy.* ¡Aquí no hay debilidad!
│
├  📌 Usa el comando */menu* para ver
│  las herramientas y comandos 
│  disponibles del dojo.
│
└────────────────────────┘`;

          await sock.sendMessage(
            from,
            { text: textoHola, mentions: [sender] },
            { quoted: msg },
          );
        } else if (esGracias) {
          cooldownChatAuto.set(claveCooldown, ahora);
          const textoGracias = `┌───  *¡RESPETO Y DISCIPLINA!*  ───┐
│
├  🤝 ¡Buen trabajo, @${senderNumber}!
├  ☯️ El esfuerzo siempre rinde frutos en 
│  el dojo.
│
├ *¿APOYAS EL ESTILO DE COBRAKAI?* ─
│
├  ☕ Si este bot te ayuda a dominar 
│  el chat y quieres mantener los 
│  servidores 24/7 sin piedad,
│  invítale un café con: */paypalme*
│
└────────────────────────┘

_¡Tu apoyo nos mantiene entrenando duro!_ 🦅`;

          await sock.sendMessage(
            from,
            { text: textoGracias, mentions: [sender] },
            { quoted: msg },
          );
        } else if (esAdios) {
          cooldownChatAuto.set(claveCooldown, ahora);
          const textoAdios = `┌───  *¡RETIRADA DEL TATAMI!*  ───┐
│
├  👋 ¡Hasta luego, @${senderNumber}!
├  🐍 Descansa y afila tus patadas.
│
├  🏆 ¡Te esperamos de vuelta en el torneo 
│  All Valley! *¡No Mercy!*
│
└────────────────────────┘`;

         await sock.sendMessage(
            from,
            { text: textoAdios, mentions: [sender] },
            { quoted: msg },
          );
        }
      }
    }
  }
}
      } catch (err) {
        console.error("[MSG ERROR]:", err);
      }
    }
  });
}

connectToWhatsApp();

process.on("unhandledRejection", (reason) => {
  console.error("[UNHANDLED REJECTION]:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[UNCAUGHT EXCEPTION]:", err);
});
