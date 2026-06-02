import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { Telegraf, Markup } from 'telegraf';
import bodyParser from 'body-parser';

import fs from 'fs';

// Fake database
let products: any[] = [
  { id: '1', name: 'Netflix Premium 1M', price: 3, stock: [], description: 'Tài khoản Netflix Premium 1 tháng. Xem trên 1 thiết bị.' },
  { id: '2', name: 'Spotify Premium 1Y', price: 12, stock: [], description: 'Nâng cấp Spotify chính chủ 1 năm.' },
  { id: '3', name: 'Youtube Premium 1M', price: 2, stock: [], description: 'Youtube không quảng cáo.' },
];

let orders: any[] = [];

// Chat database
interface ChatMessage {
  sender: 'user' | 'admin';
  text: string;
  time: string;
}

interface Conversation {
  chatId: number;
  username?: string;
  name: string;
  messages: ChatMessage[];
  unread: number;
}
let conversations: Record<number, Conversation> = {};

let botInstance: Telegraf | null = null;

let bankConfig = {
  bankName: 'MBBank',
  accountNumber: '0123456789',
  accountName: 'NGUYEN VAN A'
};

let admins = [
  { id: '1', username: 'admin', password: '123', role: 'super_admin' }, // Default Super Admin
];

let userLanguages: Record<number, 'vi' | 'en'> = {};

const DB_FILE = path.join(process.cwd(), 'db.json');

const loadData = () => {
    if (fs.existsSync(DB_FILE)) {
        try {
            const fileData = fs.readFileSync(DB_FILE, 'utf-8');
            const data = JSON.parse(fileData);
            if (data.products) products = data.products;
            if (data.orders) orders = data.orders;
            if (data.conversations) conversations = data.conversations;
            if (data.admins) admins = data.admins;
            if (data.bankConfig) bankConfig = data.bankConfig;
            if (data.userLanguages) userLanguages = data.userLanguages;
        } catch (e) {
            console.error('Error loading db.json', e);
        }
    }
};

let lastDataStr = '';
const saveData = () => {
    const data = { products, orders, conversations, admins, bankConfig, userLanguages };
    const str = JSON.stringify(data, null, 2);
    if (str !== lastDataStr) {
        fs.writeFileSync(DB_FILE, str, 'utf-8');
        lastDataStr = str;
    }
};

setInterval(saveData, 10000); // Auto-save every 10 seconds

// Load data at startup
loadData();


const notifyAdmins = (msg: string) => {
    if (!botInstance) return;
    admins.forEach(admin => {
        if (/^\d+$/.test(admin.username)) {
            botInstance.telegram.sendMessage(admin.username, msg, { parse_mode: 'Markdown' }).catch(() => {});
        }
    });
};

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

  app.use(bodyParser.json());

  let appDomain = '';
  app.use((req, res, next) => {
      const host = req.headers['x-forwarded-host'] || req.get('host');
      if (host && !host.includes('localhost') && !host.includes('127.0.0.1')) {
          appDomain = 'https://' + host;
      }
      next();
  });

  // API Routes
  app.get('/api/products', (req, res) => {
    res.json(products);
  });

  app.post('/api/products', (req, res) => {
    const newProduct = {
      id: Date.now().toString(),
      ...req.body
    };
    products.push(newProduct);
    res.json(newProduct);
  });

  app.delete('/api/products/:id', (req, res) => {
    products = products.filter(p => p.id !== req.params.id);
    res.json({ success: true });
  });

  app.post('/api/products/:id/stock', (req, res) => {
    const product = products.find(p => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    product.stock = product.stock || [];
    product.stock.push(...(req.body.stock || []));
    res.json(product);
  });

  app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const admin = admins.find(a => a.username === username && a.password === password);
    if (admin) {
        res.json({ success: true, admin: { id: admin.id, username: admin.username, role: admin.role } });
    } else {
        res.status(401).json({ success: false, error: 'Sai tài khoản hoặc mật khẩu' });
    }
  });

  app.get('/api/admins', (req, res) => {
    res.json(admins.map(a => ({ id: a.id, username: a.username, role: a.role })));
  });

  app.post('/api/admins', (req, res) => {
    const { username, password } = req.body;
    if (admins.find(a => a.username === username)) {
        return res.status(400).json({ error: 'Tài khoản đã tồn tại' });
    }
    const newAdmin = { id: Date.now().toString(), username, password, role: 'sub_admin' };
    admins.push(newAdmin);
    res.json({ id: newAdmin.id, username: newAdmin.username, role: newAdmin.role });
  });

  app.delete('/api/admins/:id', (req, res) => {
    const id = req.params.id;
    const adminIndex = admins.findIndex(a => a.id === id);
    if (adminIndex !== -1 && admins[adminIndex].role !== 'super_admin') {
        admins.splice(adminIndex, 1);
        res.json({ success: true });
    } else {
        res.status(400).json({ error: 'Không thể xoá Super Admin' });
    }
  });

  app.get('/api/orders', (req, res) => {
    res.json(orders);
  });
  
  app.get('/api/export/orders', (req, res) => {
      let csv = 'Mã Đơn,Sản Phẩm,Khách Hàng (ChatID),Tài Khoản Đã Giao,Thời Gian,Trạng Thái\n';
      orders.forEach(o => {
          const product = products.find(p => p.id === o.productId);
          const productName = product ? product.name : 'Thu hồi/Xoá';
          const account = o.deliveredAccount ? o.deliveredAccount.replace(/"/g, '""') : '';
          const time = new Date(o.date).toLocaleString('vi-VN');
          csv += `${o.id},"${productName}","${o.chatId || 'N/A'}","${account}","${time}","${o.status}"\n`;
      });
      res.header('Content-Type', 'text/csv; charset=utf-8');
      res.attachment('export_orders.csv');
      res.send(Buffer.from('\uFEFF' + csv, 'utf-8')); // BOM for Excel
  });
  
  const deliverOrder = (order: any, lang: 'vi' | 'en') => {
      const product = products.find(p => p.id === order.productId);
      if (product && product.stock && product.stock.length > 0) {
          const account = product.stock.shift();
          order.deliveredAccount = account;
          order.status = 'Completed';
          const msg = lang === 'vi' 
              ? `🎉 Cảm ơn bạn! Thanh toán thành công.\n\n🎁 Tài khoản của bạn:\n\`${account}\``
              : `🎉 Thank you! Payment successful.\n\n🎁 Your account:\n\`${account}\``;
          if (botInstance && order.chatId) {
              botInstance.telegram.sendMessage(order.chatId, msg, {parse_mode: 'Markdown'});
          }
      } else {
          const msg = lang === 'vi'
              ? t[lang].payment_success.replace('{id}', order.id) + "\n\n(Kho hàng hiện đang tạm hết tự động, Admin sẽ gửi tài khoản thủ công cho bạn sớm nhất!)"
              : t[lang].payment_success.replace('{id}', order.id) + "\n\n(Stock is empty, Admin will send the account manually soon!)";
          if (botInstance && order.chatId) {
              botInstance.telegram.sendMessage(order.chatId, msg);
          }
      }
      notifyAdmins(`✅ *ĐƠN HÀNG ĐÃ THANH TOÁN*\n- Mã đơn: \`${order.id}\`\n- Trạng thái: ${order.status}`);
  };

  app.post('/api/orders/:id/status', (req, res) => {
      const order = orders.find(o => o.id === req.params.id);
      if (order) {
          order.status = req.body.status; // e.g. 'Paid'
          if (order.status === 'Paid') {
              const lang = order.chatId ? getLang(order.chatId) : 'vi';
              deliverOrder(order, lang);
          }
          res.json({ success: true, order });
      } else {
          res.status(404).json({ error: 'Order not found' });
      }
  });

  // Webhook for Auto Bank Confirmation (e.g., from SePay or Casso)
  app.post('/api/webhook/bank', (req, res) => {
      try {
          const payloadString = JSON.stringify(req.body);
          let confirmedCount = 0;
          for (const order of orders) {
              if (order.status === 'Pending' && payloadString.includes(order.id)) {
                  order.status = 'Paid';
                  confirmedCount++;
                  const lang = order.chatId ? getLang(order.chatId) : 'vi';
                  deliverOrder(order, lang);
              }
          }
          res.json({ success: true, confirmedCount });
      } catch (e) {
          console.error('Webhook error:', e);
          res.status(500).json({ success: false });
      }
  });

  // Chat Routes for Admin
  app.get('/api/chats', (req, res) => {
      res.json(Object.values(conversations));
  });

  app.post('/api/chats/:chatId/reply', (req, res) => {
      const chatId = parseInt(req.params.chatId);
      const { text } = req.body;
      if (botInstance && conversations[chatId]) {
          botInstance.telegram.sendMessage(chatId, `👨‍💻 Admin: ${text}`).catch(console.error);
          conversations[chatId].messages.push({ sender: 'admin', text, time: new Date().toISOString() });
          conversations[chatId].unread = 0;
          res.json({ success: true });
      } else {
          res.status(404).json({ error: 'Chat not found or bot not running' });
      }
  });
  
  app.post('/api/chats/:chatId/read', (req, res) => {
      const chatId = parseInt(req.params.chatId);
      if (conversations[chatId]) {
          conversations[chatId].unread = 0;
          res.json({ success: true });
      } else {
          res.status(404).json({ error: 'Not found' });
      }
  });

  app.get('/api/status', (req, res) => {
    res.json({
        botRunning: !!process.env.TELEGRAM_BOT_TOKEN,
        providerConfigured: !!process.env.TELEGRAM_PROVIDER_TOKEN
    });
  });

  app.get('/api/config', (req, res) => {
      res.json(bankConfig);
  });
  
  app.post('/api/config', (req, res) => {
      bankConfig = { ...bankConfig, ...req.body };
      res.json(bankConfig);
  });

  // Language management
  
  const formatPrice = (priceUSD: number, lang: 'vi' | 'en') => {
      if (lang === 'vi') {
          return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(priceUSD * 25000);
      }
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(priceUSD);
  };

  const t = {
    vi: {
      welcome: '📌 Hướng dẫn nhanh:\n1. Nhấn nút "🛒 Mua hàng".\n2. Chọn sản phẩm bạn muốn mua.\n3. Chọn thanh toán bằng QR và quét mã để thanh toán.\n4. Sau khi thanh toán xong, bot sẽ tự động xử lý đơn hàng.\n\n📌 Vui lòng chọn menu:',
      help_text: '💬 Nếu cần hỗ trợ, cứ nhắn tin trực tiếp tại đây nhé! Admin sẽ trả lời bạn sớm nhất có thể.',
      empty_store: 'Xin lỗi, cửa hàng hiện đang trống.',
      buy: 'Mua',
      added_cart: 'Đã tạo đơn hàng mới!',
      thank_you: '✅ Đơn hàng *{name}* đã được tạo!\n\n💳 *HƯỚNG DẪN THANH TOÁN TỰ ĐỘNG*\nNgân hàng: {bankName}\nSTK: {accountNumber}\nTên: {accountName}\nSố tiền: {price}\nNội dung CK: `{id}`\n\n_(Vui lòng thanh toán theo thông tin trên, Admin sẽ xác nhận sớm nhất)_',
      not_found_alert: 'Không tìm thấy sản phẩm.',
      not_found_msg: '❌ Xin lỗi, sản phẩm này không còn khả dụng.',
      choose_lang: 'Vui lòng chọn ngôn ngữ / Please choose your language:',
      lang_set: 'Ngôn ngữ đã được đặt thành Tiếng Việt 🇻🇳',
      received_msg: 'Đã gửi tin nhắn đến bộ phận CSKH. Vui lòng đợi trong giây lát!',
      payment_success: '🎉 Đơn hàng #{id} của bạn đã được THANH TOÁN THÀNH CÔNG!'
    },
    en: {
      welcome: '📌 Quick Guide:\n1. Click "🛒 Shop".\n2. Choose a product to buy.\n3. Pay via QR or Transfer.\n4. Order will be processed automatically after payment.\n\n📌 Please choose a menu:',
      help_text: '💬 If you need support, just type a message here! Admin will reply shortly.',
      empty_store: 'Sorry, our store is currently empty.',
      buy: 'Buy',
      added_cart: 'Order created!',
      thank_you: '✅ Order for *{name}* created!\n\n💳 *AUTOMATED PAYMENT INSTRUCTIONS*\nBank: {bankName}\nAccount: {accountNumber}\nName: {accountName}\nAmount: {price}\nTransfer Memo: `{id}`\n\n_(Please transfer to the account above. Admin will confirm shortly.)_',
      not_found_alert: 'Product not found.',
      not_found_msg: '❌ Sorry, this product is no longer available.',
      choose_lang: 'Please choose your language / Vui lòng chọn ngôn ngữ của bạn:',
      lang_set: 'Language has been set to English 🇬🇧',
      received_msg: 'Message sent to support! We will reply shortly.',
      payment_success: '🎉 Your order #{id} has been PAID SUCCESSFULLY!'
    }
  };

  const getLang = (userId?: number) => (userId && userLanguages[userId]) ? userLanguages[userId] : 'vi'; // Default VI

  const getMainMenu = (lang: 'vi' | 'en') => {
      const labels = lang === 'vi' ? {
          buy: '🛒 Mua hàng',
          profile: '👤 Hồ sơ',
          history: '🧿 Lịch sử mua',
          wallet: '👛 Ví',
          support: '💬 Hỗ trợ',
          lang: '🌐 Ngôn ngữ'
      } : {
          buy: '🛒 Shop',
          profile: '👤 Profile',
          history: '🧿 History',
          wallet: '👛 Wallet',
          support: '💬 Support',
          lang: '🌐 Language'
      };

      return Markup.inlineKeyboard([
          [Markup.button.callback(labels.buy, 'action_shop')],
          [Markup.button.callback(labels.profile, 'action_profile'), Markup.button.callback(labels.history, 'action_history')],
          [Markup.button.callback(labels.wallet, 'action_wallet')],
          [Markup.button.callback(labels.support, 'action_support')],
          [Markup.button.callback(labels.lang, 'action_lang')]
      ]);
  };

  // Telegram Bot Setup
  if (process.env.TELEGRAM_BOT_TOKEN) {
    try {
        const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);
        botInstance = bot;

        bot.start((ctx) => {
          const lang = getLang(ctx.from?.id);
          ctx.reply(t[lang].welcome, getMainMenu(lang));
        });
        
        bot.command('admin', (ctx) => {
            if (!appDomain) {
                return ctx.reply('⚠️ Hệ thống chưa nhận diện được tên miền. Vui lòng mở trang web trên trình duyệt 1 lần trước để kích hoạt tính năng này.');
            }
            
            ctx.reply('🔧 Mở Bảng Điều Khiển Admin (Web App)', {
                reply_markup: {
                    inline_keyboard: [
                        [{ text: '🖥️ Mở Dashboard', web_app: { url: appDomain } }]
                    ]
                }
            }).catch(console.error);
        });

        const showHelp = (ctx: any) => {
            const lang = getLang(ctx.from?.id);
            if (ctx.callbackQuery) ctx.answerCbQuery();
            ctx.reply(t[lang].help_text);
        };
        bot.command('help', showHelp);
        bot.action('action_support', showHelp);

        const showProducts = async (ctx: any) => {
             const lang = getLang(ctx.from?.id);
             if (ctx.callbackQuery) ctx.answerCbQuery();
             
             if (products.length === 0) {
                 return ctx.reply(t[lang].empty_store);
             }
             
             for (const product of products) {
                 await ctx.reply(
                     `📦 *${product.name}*\n💰 ${formatPrice(product.price, lang)}\n📝 ${product.description}`,
                     {
                         parse_mode: 'Markdown',
                         ...Markup.inlineKeyboard([
                             Markup.button.callback(`${t[lang].buy} ${product.name}`, `buy_${product.id}`)
                         ])
                     }
                 );
             }
        };

        bot.command('shop', showProducts);
        bot.action('action_shop', showProducts);
        bot.hears('🛒 Mua sắm', showProducts);
        bot.hears('🛒 Mua hàng', showProducts);
        bot.hears('🛒 Shop', showProducts);
        bot.hears('Mua hàng', showProducts);
        bot.hears('Shop', showProducts);

        const showLanguageMenu = (ctx: any) => {
            const lang = getLang(ctx.from?.id);
            if (ctx.callbackQuery) ctx.answerCbQuery();
            ctx.reply(t[lang].choose_lang, Markup.inlineKeyboard([
                [Markup.button.callback('🇻🇳 Tiếng Việt', 'setlang_vi')],
                [Markup.button.callback('🇬🇧 English', 'setlang_en')]
            ]));
        }
        
        bot.command('lang', showLanguageMenu);
        bot.action('action_lang', showLanguageMenu);

        bot.action(['action_profile', 'action_history', 'action_wallet'], (ctx) => {
            ctx.answerCbQuery('Tính năng đang phát triển / Coming soon 🚀');
        });

        const soon = (ctx: any) => ctx.reply('Tính năng đang phát triển / Coming soon 🚀');
        bot.hears(['👤 Hồ sơ', '👤 Profile', '🧿 Lịch sử mua', '🧿 History', '👛 Ví', '👛 Wallet'], soon);
        bot.hears(['💬 Hỗ trợ', '💬 Support'], showHelp);
        bot.hears(['🌐 Ngôn ngữ', '🌐 Language'], showLanguageMenu);

        bot.action(/^setlang_(vi|en)$/, (ctx) => {
            const selectedLang = ctx.match[1] as 'vi' | 'en';
            if (ctx.from?.id) {
                userLanguages[ctx.from.id] = selectedLang;
            }
            ctx.answerCbQuery();
            ctx.reply(t[selectedLang].lang_set, getMainMenu(selectedLang));
        });

        bot.action(/^buy_(.+)$/, (ctx) => {
            const productId = ctx.match[1];
            const product = products.find(p => p.id === productId);
            const lang = getLang(ctx.from?.id);
            
            if (product) {
                const baseId = Date.now().toString().slice(-6); // Shorter ID for memo
                const order = {
                    id: baseId,
                    productId: product.id,
                    productName: product.name,
                    price: product.price,
                    customer: ctx.from?.first_name || 'Unknown',
                    username: ctx.from?.username,
                    chatId: ctx.chat?.id,
                    status: 'Pending',
                    date: new Date().toISOString()
                };
                orders.push(order);
                ctx.answerCbQuery(t[lang].added_cart);
                
                notifyAdmins(`🛒 *ĐƠN HÀNG MỚI*\n- Khách: @${ctx.from?.username || ctx.from?.first_name}\n- Mã đơn: \`${order.id}\`\n- Sản phẩm: ${product.name}`);

                if (process.env.TELEGRAM_PROVIDER_TOKEN) {
                    // Start Real Payment via Telegram Invoices
                    ctx.replyWithInvoice({
                        title: product.name,
                        description: product.description || 'Thanh toán đơn hàng',
                        payload: order.id, // Pass order ID to link payment
                        provider_token: process.env.TELEGRAM_PROVIDER_TOKEN,
                        currency: 'USD',
                        prices: [{ label: product.name, amount: Math.round(product.price * 100) }] // price in cents
                    }).catch(_err => {
                        // Fallback to manual if invoice fails
                        const finalMsg = t[lang].thank_you
                            .replace('{name}', product.name)
                            .replace('{id}', order.id)
                            .replace('{price}', formatPrice(product.price, lang))
                            .replace('{bankName}', bankConfig.bankName)
                            .replace('{accountNumber}', bankConfig.accountNumber)
                            .replace('{accountName}', bankConfig.accountName);
                        
                        const amountVND = Math.round(product.price * 25000);
                        const qrUrl = `https://img.vietqr.io/image/${bankConfig.bankName}-${bankConfig.accountNumber}-compact2.png?amount=${amountVND}&addInfo=${order.id}&accountName=${encodeURIComponent(bankConfig.accountName)}`;
                        
                        ctx.replyWithPhoto({ url: qrUrl }, { caption: finalMsg, parse_mode: 'Markdown' }).catch(() => {
                            ctx.reply(finalMsg, {parse_mode: 'Markdown'});
                        });
                    });
                } else {
                    // Manual Bank Transfer Fallback
                    const finalMsg = t[lang].thank_you
                        .replace('{name}', product.name)
                        .replace('{id}', order.id)
                        .replace('{price}', formatPrice(product.price, lang))
                        .replace('{bankName}', bankConfig.bankName)
                        .replace('{accountNumber}', bankConfig.accountNumber)
                        .replace('{accountName}', bankConfig.accountName);
                    
                    const amountVND = Math.round(product.price * 25000);
                    const qrUrl = `https://img.vietqr.io/image/${bankConfig.bankName}-${bankConfig.accountNumber}-compact2.png?amount=${amountVND}&addInfo=${order.id}&accountName=${encodeURIComponent(bankConfig.accountName)}`;
                    
                    ctx.replyWithPhoto({ url: qrUrl }, { caption: finalMsg, parse_mode: 'Markdown' }).catch(() => {
                        ctx.reply(finalMsg, {parse_mode: 'Markdown'});
                    });
                }
            } else {
                ctx.answerCbQuery(t[lang].not_found_alert);
                ctx.reply(t[lang].not_found_msg);
            }
        });

        // Handle Checkout Queries
        bot.on('pre_checkout_query', (ctx) => {
            // Can check inventory here if needed before approving
            ctx.answerPreCheckoutQuery(true).catch(console.error);
        });

        // Handle Successful Payment
        bot.on('successful_payment', (ctx) => {
            if (!ctx.message || !('successful_payment' in ctx.message)) return;
            const payload = ctx.message.successful_payment.invoice_payload; // order id
            const order = orders.find(o => o.id === payload);
            if (order) {
                order.status = 'Paid';
                const lang = getLang(ctx.from?.id);
                deliverOrder(order, lang);
            }
        });

        // Catch-all for text messages to route to Admin Chat
        bot.on('text', (ctx) => {
            const chatId = ctx.from.id;
            const text = ctx.message.text;
            const lang = getLang(chatId);
            
            if (!conversations[chatId]) {
                conversations[chatId] = {
                    chatId,
                    username: ctx.from.username,
                    name: ctx.from.first_name || 'User',
                    messages: [],
                    unread: 0
                };
            }
            
            conversations[chatId].messages.push({
                sender: 'user',
                text,
                time: new Date().toISOString()
            });
            conversations[chatId].unread += 1;
            
            // Only confirm reception once per conversation initialization or rarely (mocked simple here)
            if (conversations[chatId].messages.length === 1) {
                ctx.reply(t[lang].received_msg);
            }
        });

        bot.catch((err, ctx) => {
            console.error(`Ooops, encountered an error for ${ctx.updateType}`, err);
        });

        bot.launch();
        console.log('Telegram bot started successfully!');

        // Enable graceful stop
        process.once('SIGINT', () => { if(botInstance) botInstance.stop('SIGINT') });
        process.once('SIGTERM', () => { if(botInstance) botInstance.stop('SIGTERM') });
    } catch (error) {
        console.error('Failed to start Telegram bot:', error);
    }
  } else {
    console.warn('TELEGRAM_BOT_TOKEN is not set. The bot will not start.');
  }


  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
