const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const EventEmitter = require('events');
const { createLogger } = require('./services/logger');
const log = createLogger('WABot');

class WABot extends EventEmitter {
  constructor() {
    super();
    this.client = new Client({
      authStrategy: new LocalAuth(),
      puppeteer: { args: ['--no-sandbox', '--disable-setuid-sandbox'] }
    });

    // Mapping chatId -> { expectedOptions: { "1": "cb_a", "2": "cb_b" } }
    this.expectedOptions = new Map();
    this.textListeners = [];

    this.client.on('qr', (qr) => {
      qrcode.generate(qr, { small: true });
      log.info('Silakan scan QR Code di atas dengan WhatsApp Anda.');
    });

    this.client.on('ready', () => {
      log.info('WhatsApp Client is ready!');
    });

    this.client.on('message', async (msg) => {
      if (msg.isStatus || msg.id.participant) return; // Abaikan status & grup sementara
      
      const chatId = msg.from;
      // Normalisasi ID WhatsApp agar kompatibel dengan existing userStore (ubah '@c.us' jadi string angka saja jika perlu, tapi biarkan dulu)
      let mockMsg;
      if (msg.hasMedia) {
        try {
          msg.mediaData = await msg.downloadMedia();
        } catch (err) {
          log.error('Failed to download media', err);
        }
      }
      mockMsg = this._createMockMessage(msg);

      // Cek apakah pesan cocok dengan expectedOptions (pilihan menu)
      const optionsMap = this.expectedOptions.get(chatId);
      let isCallback = false;

      if (optionsMap && msg.body) {
        const choice = msg.body.trim();
        if (optionsMap[choice]) {
          isCallback = true;
          // Emit sebagai callback_query
          const callbackQuery = {
            id: msg.id.id,
            from: mockMsg.from,
            message: mockMsg,
            data: optionsMap[choice]
          };
          this.expectedOptions.delete(chatId); // Clear options setelah dipilih
          this.emit('callback_query', callbackQuery);
        }
      }

      if (!isCallback) {
        // Emit sebagai pesan biasa (catch-all)
        this.emit('message', mockMsg);

        // Emit khusus untuk regex onText
        this.textListeners.forEach(listener => {
          const match = msg.body.match(listener.regex);
          if (match) {
            listener.callback(mockMsg, match);
          }
        });
      }
    });

    this.client.initialize();
  }

  _createMockMessage(waMsg) {
    // WA format: 628123456789@c.us
    // Kita hapus @c.us untuk ID, atau biarkan. Lebih aman biarkan string karena userStore sudah pakai String(userId).
    // Tapi userStore mungkin menyimpan ID tanpa '@c.us'. Kita biarkan as is.
    const senderId = waMsg.from; 
    
    return {
      message_id: waMsg.id.id,
      from: {
        id: senderId,
        is_bot: false,
        first_name: waMsg._data.notifyName || 'User',
        username: senderId.split('@')[0],
      },
      chat: {
        id: senderId,
        type: 'private',
      },
      date: waMsg.timestamp,
      text: waMsg.body || (waMsg.hasMedia ? '[Media]' : ''),
      media: waMsg.mediaData || null,
    };
  }

  // Wrapper node-telegram-bot-api sendMessage
  async sendMessage(chatId, text, options = {}) {
    let finalMsg = text;
    let optionsMap = null;

    if (options.reply_markup && options.reply_markup.inline_keyboard) {
      optionsMap = {};
      let counter = 1;
      finalMsg += '\n\n*Pilih Menu (Ketik Angka):*\n';
      
      options.reply_markup.inline_keyboard.forEach(row => {
        row.forEach(button => {
          finalMsg += `${counter}. ${button.text}\n`;
          optionsMap[String(counter)] = button.callback_data;
          counter++;
        });
      });
      
      this.expectedOptions.set(chatId, optionsMap);
    } else {
      // Jika tidak ada keyboard, clear expected options agar tidak bentrok
      this.expectedOptions.delete(chatId);
    }

    // Convert Telegram Markdown (kalau ada) ke WA format jika perlu
    // WhatsApp menggunakan * untuk bold, _ untuk italic.
    // Di telegram biasanya *teks* atau **teks**.
    finalMsg = finalMsg.replace(/\*\*(.*?)\*\*/g, '*$1*'); // ganti ** menjadi *

    await this.client.sendMessage(chatId, finalMsg);
    return { message_id: Date.now(), chat: { id: chatId } }; // mock return
  }

  // Mock editMessageText -> Kirim pesan baru di WA
  async editMessageText(text, options = {}) {
    return this.sendMessage(options.chat_id, text, options);
  }

  // Mock editMessageReplyMarkup
  async editMessageReplyMarkup(replyMarkup, options = {}) {
    // Karena WA tidak bisa edit pesan, kita kirim ulang menunya
    return this.sendMessage(options.chat_id, '*Update Menu:*', { reply_markup: replyMarkup });
  }

  // Mock answerCallbackQuery
  async answerCallbackQuery(callbackQueryId, options = {}) {
    return Promise.resolve(true);
  }

  // Mock sendChatAction
  async sendChatAction(chatId, action) {
    // Di WA bisa memicu typing, tapi untuk sekarang kita return mock saja
    // const chat = await this.client.getChatById(chatId);
    // if (action === 'typing') await chat.sendStateTyping();
    return Promise.resolve(true);
  }

  // Mock getMe
  async getMe() {
    return Promise.resolve({
      username: 'MoneyFlowID_WABot',
      first_name: 'MoneyFlowID WA'
    });
  }

  // Helper untuk router command (mirip bot.onText)
  onText(regex, callback) {
    this.textListeners.push({ regex, callback });
  }
}

module.exports = WABot;
