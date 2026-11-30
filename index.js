import makeWASocket, {
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import pino from 'pino';
import readline from 'readline';

// Helper to take phone number input from terminal
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (text) => new Promise((resolve) => rl.question(text, resolve));

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('./session');
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }), // Keeps terminal clean
        auth: state,
        printQRInTerminal: false,
        browser: ['Ubuntu', 'Chrome', '20.0.04'] // Required for Pairing Code to work reliably
    });

    // 1. Handle Pairing Code if not logged in yet
    if (!sock.authState.creds.registered) {
        const phoneNumber = await question('Enter your WhatsApp number (e.g., 8801XXXXXXXXX): ');
        const cleanNumber = phoneNumber.replace(/[^0-9]/g, '');
        
        // Wait 2 seconds for socket initialization before requesting code
        setTimeout(async () => {
            let code = await sock.requestPairingCode(cleanNumber);
            code = code?.match(/.{1,4}/g)?.join('-') || code;
            console.log(`\n🔑 Your Pairing Code: ${code}\n`);
        }, 2000);
    }

    // Save session credentials automatically
    sock.ev.on('creds.update', saveCreds);

    // 2. Connection Updates & "Bot connected" DM
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'open') {
            console.log('✅ Bot Connected Successfully!');
            rl.close();

            // Get connected bot's own JID and send DM
            const botJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
            await sock.sendMessage(botJid, { text: 'Bot connected' });
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('⚠️ Connection closed. Reconnecting:', shouldReconnect);
            if (shouldReconnect) startBot();
        }
    });

    // 3. Message Listener (Only .ping command)
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const msg = messages[0];
        if (!msg.message) return;

        // Extract plain text from standard or extended text messages
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        const sender = msg.key.remoteJid;

        if (text.trim().toLowerCase() === '.ping') {
            const start = Date.now();
            await sock.sendMessage(sender, { text: 'Pong!' }, { quoted: msg });
            const latency = Date.now() - start;
            await sock.sendMessage(sender, { text: `⚡ Speed: ${latency}ms` });
        }
    });
}

startBot();
