import React, { useState, useEffect, useRef } from 'react';
import { Package, ShoppingCart, Plus, Trash2, Bot, AlertCircle, LayoutDashboard, Settings, Code, Activity, Search, MessageSquare, Send, CheckCircle2, Clock, Upload, Users, LogOut, Lock } from 'lucide-react';
import * as XLSX from 'xlsx';

interface Product {
  id: string;
  name: string;
  price: number;
  description: string;
  stock?: string[];
}

interface Order {
  id: string;
  productId: string;
  productName: string;
  price: number;
  customer: string;
  username?: string;
  status?: string;
  date: string;
}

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

export default function App() {
  const [currentUser, setCurrentUser] = useState<{id: string, username: string, role: string} | null>(() => {
    try {
        const saved = localStorage.getItem('adminUser');
        return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });
  
  const [loginUsername, setLoginUsername] = useState(() => {
     try {
         return (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.id?.toString() || '';
     } catch { return ''; }
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [adminsList, setAdminsList] = useState<{id: string, username: string, role: string}[]>([]);
  const [newAdminUsername, setNewAdminUsername] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');

  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [botRunning, setBotRunning] = useState(false);
  const [providerConfigured, setProviderConfigured] = useState(false);
  const [activeTab, setActiveTab] = useState<'products' | 'orders' | 'chat' | 'admins' | 'settings'>('products');
  const [selectedChat, setSelectedChat] = useState<number | null>(null);
  const [bankConfig, setBankConfig] = useState({ bankName: '', accountNumber: '', accountName: '' });
  const [bankConfigSaving, setBankConfigSaving] = useState(false);
  
  // New Product Form
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newDescription, setNewDescription] = useState('');

  // Chat Input
  const [replyText, setReplyText] = useState('');
  const chatBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
        if ((window as any).Telegram?.WebApp) {
            (window as any).Telegram.WebApp.expand();
        }
    } catch (e) {}
    fetchData();
    const interval = setInterval(fetchData, 3000); // Poll every 3s
    return () => clearInterval(interval);
  }, []);
  
  useEffect(() => {
      if (activeTab === 'chat' && chatBottomRef.current) {
          chatBottomRef.current.scrollIntoView({ behavior: 'smooth' });
      }
  }, [chats, selectedChat, activeTab]);

  const fetchData = async () => {
    try {
      const endpoints = [
        fetch('/api/products'),
        fetch('/api/orders'),
        fetch('/api/chats'),
        fetch('/api/status'),
        fetch('/api/config')
      ];
      if (currentUser?.role === 'super_admin') {
          endpoints.push(fetch('/api/admins'));
      }
      
      const resps = await Promise.all(endpoints);
      
      const parseIfJson = async (res: Response) => {
          if (!res.ok) return null;
          const contentType = res.headers.get("content-type");
          if (contentType && contentType.includes("application/json")) {
              return await res.json();
          }
          return null;
      };

      const productsData = await parseIfJson(resps[0]);
      if (productsData) setProducts(productsData);

      const ordersData = await parseIfJson(resps[1]);
      if (ordersData) setOrders(ordersData);

      const chatsData = await parseIfJson(resps[2]);
      if (chatsData) setChats(chatsData);

      const configData = await parseIfJson(resps[4]);
      if (configData) setBankConfig(configData);

      const statusData = await parseIfJson(resps[3]);
      if (statusData) {
          setBotRunning(statusData.botRunning);
          setProviderConfigured(statusData.providerConfigured);
      }

      if (resps[5]) {
          const adminsData = await parseIfJson(resps[5]);
          if (adminsData) setAdminsList(adminsData);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    }
  };

  const handleStockUpload = async (e: React.ChangeEvent<HTMLInputElement>, productId: string) => {
      const file = e.target.files?.[0];
      if (!file) return;
      
      const reader = new FileReader();
      reader.onload = async (evt) => {
          const arrayBuffer = evt.target?.result as ArrayBuffer;
          const data = new Uint8Array(arrayBuffer);
          const wb = XLSX.read(data, { type: 'array' });
          const wsname = wb.SheetNames[0];
          const ws = wb.Sheets[wsname];
          const json = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
          
          // Flatten into strings, ignore empty rows
          const stockItems = json.map(row => row.join('|').trim()).filter(s => s.length > 0);
          
          if (stockItems.length > 0) {
              await fetch(`/api/products/${productId}/stock`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ stock: stockItems })
              });
              fetchData();
              alert(`Đã thêm ${stockItems.length} tài khoản thành công!`);
          }
      };
      reader.readAsArrayBuffer(file);
      e.target.value = ''; // Reset input
  };

  const addProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName || !newPrice) return;
    
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          price: Number(newPrice),
          description: newDescription
        })
      });
      
      if (res.ok) {
        setNewName('');
        setNewPrice('');
        setNewDescription('');
        fetchData();
      }
    } catch (error) {
      console.error('Error adding product:', error);
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      const res = await fetch(`/api/products/${id}`, { method: 'DELETE' });
      if (res.ok) fetchData();
    } catch (error) {
       console.error('Error deleting product:', error);
    }
  };

  const updateOrderStatus = async (id: string, status: string) => {
      try {
          const res = await fetch(`/api/orders/${id}/status`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status })
          });
          if (res.ok) fetchData();
      } catch (error) {
          console.error('Error auto-confirming payment', error);
      }
  }

  const sendReply = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedChat || !replyText.trim()) return;
      
      const currentChatId = selectedChat;
      const text = replyText;
      setReplyText('');
      
      try {
          await fetch(`/api/chats/${currentChatId}/reply`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text })
          });
          fetchData();
      } catch(e) {
          console.error(e);
      }
  }
  
  const handleSelectChat = async (chatId: number) => {
      setSelectedChat(chatId);
      await fetch(`/api/chats/${chatId}/read`, { method: 'POST' });
      fetchData();
  }

  const totalUnread = chats.reduce((acc, chat) => acc + (chat.unread || 0), 0);

  const handleLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoginError('');
      try {
          const res = await fetch('/api/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ username: loginUsername, password: loginPassword })
          });
          const data = await res.json();
          if (data.success) {
              setCurrentUser(data.admin);
              localStorage.setItem('adminUser', JSON.stringify(data.admin));
              setLoginUsername('');
              setLoginPassword('');
          } else {
              setLoginError(data.error);
          }
      } catch (e) {
          setLoginError('Đã xảy ra lỗi hệ thống');
      }
  };

  const handleLogout = () => {
      setCurrentUser(null);
      localStorage.removeItem('adminUser');
  };

  const addAdmin = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
          const res = await fetch('/api/admins', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ username: newAdminUsername, password: newAdminPassword })
          });
          if (res.ok) {
              setNewAdminUsername('');
              setNewAdminPassword('');
              fetchData();
          } else {
              const data = await res.json();
              alert(data.error);
          }
      } catch (e) {
          console.error(e);
      }
  };

  const deleteAdmin = async (id: string) => {
      try {
          await fetch(`/api/admins/${id}`, { method: 'DELETE' });
          fetchData();
      } catch (e) {
          console.error(e);
      }
  };

  const saveBankConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankConfigSaving(true);
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bankConfig)
      });
      if (res.ok) {
        setBankConfig(await res.json());
      }
    } catch (e) {
      console.error(e);
    }
    setBankConfigSaving(false);
  };

  if (!currentUser) {
      return (
          <div className="min-h-screen bg-[#f0f2f5] flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8">
                  <div className="flex flex-col items-center mb-8">
                      <div className="w-14 h-14 bg-blue-600 rounded-2xl flex items-center justify-center shadow-lg mb-4">
                          <Lock className="w-7 h-7 text-white" />
                      </div>
                      <h2 className="text-2xl font-bold text-gray-900">Đăng nhập Admin</h2>
                  </div>
                  <form onSubmit={handleLogin} className="space-y-5">
                      {loginError && (
                          <div className="p-3 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm font-medium">
                              {loginError}
                          </div>
                      )}
                      <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">Tài khoản (hoặc Telegram ID)</label>
                          <input 
                              type="text"
                              value={loginUsername}
                              onChange={e => setLoginUsername(e.target.value)}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium text-gray-900 outline-none"
                              placeholder="admin"
                              required
                          />
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">Mật khẩu</label>
                          <input 
                              type="password"
                              value={loginPassword}
                              onChange={e => setLoginPassword(e.target.value)}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium text-gray-900 outline-none"
                              placeholder="••••••••"
                              required
                          />
                      </div>
                      <button 
                          type="submit"
                          className="w-full flex justify-center py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-all"
                      >
                          Đăng nhập
                      </button>
                  </form>
              </div>
          </div>
      );
  }

  return (
    <div className="h-screen w-full bg-[#f0f2f5] flex font-sans text-gray-800 overflow-hidden">
        {/* Sidebar Nav */}
        <aside className="w-16 h-full bg-[#1c252e] hidden md:flex flex-col items-center py-6 space-y-8 border-r border-gray-700 shrink-0">
            <div className="w-10 h-10 bg-blue-500 rounded-xl flex items-center justify-center text-white font-bold text-xl">
                <Bot size={24}/>
            </div>
            <nav className="flex flex-col space-y-6">
                <div onClick={() => setActiveTab('products')} className={`p-2 rounded-lg cursor-pointer ${activeTab === 'products' ? 'bg-blue-500/20 text-blue-400' : 'text-gray-400 hover:text-white'}`}>
                    <Package size={24} />
                </div>
                <div onClick={() => setActiveTab('orders')} className={`p-2 rounded-lg cursor-pointer relative ${activeTab === 'orders' ? 'bg-blue-500/20 text-blue-400' : 'text-gray-400 hover:text-white'}`}>
                    <ShoppingCart size={24} />
                    {orders.filter(o => o.status === 'Pending').length > 0 && (
                        <div className="absolute top-1.5 right-1.5 w-2 h-2 bg-amber-500 rounded-full"></div>
                    )}
                </div>
                <div onClick={() => setActiveTab('chat')} className={`p-2 rounded-lg cursor-pointer relative ${activeTab === 'chat' ? 'bg-blue-500/20 text-blue-400' : 'text-gray-400 hover:text-white'}`}>
                    <MessageSquare size={24} />
                    {totalUnread > 0 && (
                        <div className="absolute top-1 right-1 bg-red-500 text-white text-[10px] w-4 h-4 rounded-full flex items-center justify-center font-bold">
                            {totalUnread > 9 ? '9+' : totalUnread}
                        </div>
                    )}
                </div>
                <div className="p-2 text-gray-400 hover:text-white pb-6 pt-2 border-b border-gray-700 cursor-pointer">
                    <Activity size={24} />
                </div>
                {currentUser?.role === 'super_admin' && (
                    <div onClick={() => setActiveTab('admins')} className={`p-2 rounded-lg cursor-pointer ${activeTab === 'admins' ? 'bg-blue-500/20 text-blue-400' : 'text-gray-400 hover:text-white'}`}>
                        <Users size={24} />
                    </div>
                )}
                <div onClick={() => setActiveTab('settings')} className={`p-2 rounded-lg cursor-pointer ${activeTab === 'settings' ? 'bg-blue-500/20 text-blue-400' : 'text-gray-400 hover:text-white'}`}>
                    <Settings size={24} />
                </div>
            </nav>
            <div className="mt-auto mb-6 flex flex-col items-center space-y-4">
                <button onClick={handleLogout} className="p-2 text-gray-400 hover:text-red-400 cursor-pointer" title="Đăng xuất">
                    <LogOut size={20} />
                </button>
                <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center font-bold text-white uppercase shadow">
                    {currentUser?.username?.charAt(0) || 'A'}
                </div>
            </div>
        </aside>

        {/* Main Content Wrapper */}
        <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Header */}
            <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-6 shrink-0">
                <div className="flex items-center">
                    <h1 className="text-xl font-bold mr-4">Bot Store Manager</h1>
                    {botRunning ? (
                        <span className="px-2 py-1 bg-green-100 text-green-700 text-xs font-semibold rounded-md uppercase whitespace-nowrap flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>Online</span>
                    ) : (
                        <span className="px-2 py-1 bg-amber-100 text-amber-700 text-xs font-semibold rounded-md uppercase whitespace-nowrap flex items-center gap-1.5"><AlertCircle size={12}/>Offline</span>
                    )}
                </div>
                <div className="flex space-x-3 items-center">
                    <button className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition shadow-sm">Cập nhật Bot</button>
                    <button onClick={handleLogout} className="p-2 text-gray-500 hover:text-red-500 md:hidden" title="Đăng xuất">
                        <LogOut size={20} />
                    </button>
                    <button onClick={() => setActiveTab('settings')} className="p-2 border border-gray-200 rounded-lg text-gray-500 hover:bg-gray-50 md:hidden">
                        <Settings size={20} />
                    </button>
                </div>
            </header>

            {/* Content Area */}
            <main className="flex-1 p-6 overflow-auto">
                <div className="max-w-7xl mx-auto space-y-6">
                    {!botRunning ? (
                        <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-blue-800 shadow-sm">
                            <h3 className="font-semibold flex items-center gap-2 mb-1 text-sm">
                                <AlertCircle size={16} /> 
                                Action Required: Setup Telegram Bot
                            </h3>
                            <p className="text-xs opacity-90 mb-2">
                                Your Telegram bot won't work until you provide your bot token.
                            </p>
                            <ol className="list-decimal pl-5 text-[11px] space-y-1 opacity-90">
                                <li>Message <strong>@BotFather</strong> on Telegram and create a new bot.</li>
                                <li>Copy the HTTP API access token provided by BotFather.</li>
                                <li>Go to the <strong>Secrets</strong> panel in AI Studio settings and add a new secret named <code>TELEGRAM_BOT_TOKEN</code>.</li>
                                <li>The server will restart automatically and connect.</li>
                            </ol>
                        </div>
                    ) : !providerConfigured ? (
                        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 shadow-sm">
                            <h3 className="font-semibold flex items-center gap-2 mb-1 text-sm">
                                <AlertCircle size={16} /> 
                                Action Required: Add Payment Provider Token
                            </h3>
                            <p className="text-xs opacity-90 mb-2">
                                Real payments are currently disabled. The bot is using manual bank transfer fallback. To enable native Telegram Payments (e.g. via Stripe):
                            </p>
                            <ol className="list-decimal pl-5 text-[11px] space-y-1 opacity-90">
                                <li>Go to <strong>@BotFather</strong>, select your bot, go to <strong>Payments</strong>, and choose a provider (like Stripe Test or Live).</li>
                                <li>Copy the Payment Provider Token.</li>
                                <li>Add a new secret in AI Studio named <code>TELEGRAM_PROVIDER_TOKEN</code>.</li>
                            </ol>
                        </div>
                    ) : null}

                    {/* Mobile Tabs */}
                    <div className="flex space-x-6 border-b border-gray-200 mb-6 px-1 md:hidden">
                        <button 
                            onClick={() => setActiveTab('products')}
                            className={`pb-3 text-sm font-bold transition-colors ${activeTab === 'products' ? 'border-b-2 border-blue-500 text-blue-600 -mb-[1px]' : 'text-gray-400 hover:text-gray-700'}`}
                        >
                            Products ({products.length})
                        </button>
                        <button 
                            onClick={() => setActiveTab('orders')}
                            className={`pb-3 text-sm font-bold transition-colors ${activeTab === 'orders' ? 'border-b-2 border-blue-500 text-blue-600 -mb-[1px]' : 'text-gray-400 hover:text-gray-700'}`}
                        >
                            Orders ({orders.length})
                        </button>
                        <button 
                            onClick={() => setActiveTab('chat')}
                            className={`pb-3 text-sm font-bold transition-colors flex items-center gap-1 ${activeTab === 'chat' ? 'border-b-2 border-blue-500 text-blue-600 -mb-[1px]' : 'text-gray-400 hover:text-gray-700'}`}
                        >
                            Chat 
                            {totalUnread > 0 && <span className="bg-red-500 text-white text-[10px] w-4 h-4 rounded-full flex items-center justify-center font-bold">{totalUnread}</span>}
                        </button>
                    </div>

                    {activeTab === 'products' && (
                        <div className="grid lg:grid-cols-12 gap-6">
                            {/* Column 1: Config / Add form */}
                            <div className="lg:col-span-4 flex flex-col space-y-6">
                                <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
                                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-4">Thêm Sản phẩm mới</h3>
                                    <form onSubmit={addProduct} className="space-y-4">
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Product Name</label>
                                            <input 
                                                required
                                                value={newName}
                                                onChange={e => setNewName(e.target.value)}
                                                className="w-full text-sm bg-gray-50 border border-gray-200 rounded px-3 py-2 text-gray-600 focus:outline-none focus:border-blue-500 transition-colors"
                                                placeholder="e.g. Mechanical Keyboard"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Price ($)</label>
                                            <input 
                                                required
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={newPrice}
                                                onChange={e => setNewPrice(e.target.value)}
                                                className="w-full text-sm bg-gray-50 border border-gray-200 rounded px-3 py-2 text-gray-600 focus:outline-none focus:border-blue-500 transition-colors font-mono"
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Description</label>
                                            <textarea 
                                                value={newDescription}
                                                onChange={e => setNewDescription(e.target.value)}
                                                rows={3}
                                                className="w-full text-sm bg-gray-50 border border-gray-200 rounded px-3 py-2 text-gray-600 focus:outline-none focus:border-blue-500 transition-colors resize-none"
                                                placeholder="Details about this product..."
                                            />
                                        </div>
                                        <button 
                                            type="submit"
                                            className="w-full py-2 bg-blue-600 flex items-center justify-center gap-2 text-white rounded text-sm font-medium hover:bg-blue-700 transition"
                                        >
                                            <Plus size={16} /> Thêm vào Kho
                                        </button>
                                    </form>
                                </section>
                                
                                <section className="bg-white rounded-xl shadow-sm border border-gray-100 flex flex-col p-4">
                                    <div className="flex justify-between items-center mb-4">
                                        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Thông tin Hệ thống</h3>
                                    </div>
                                    <div className="space-y-4">
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Webhook URL</label>
                                            <div className="text-[11px] text-blue-600 bg-blue-50 p-2 rounded break-all border border-blue-100">
                                                https://api.shopbot.vn/hook/bot-webhook
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Cơ sở dữ liệu</label>
                                            <div className="text-sm bg-gray-50 border border-gray-200 rounded px-3 py-2 font-mono text-gray-600">
                                                In-Memory (Local)
                                            </div>
                                        </div>
                                    </div>
                                </section>
                            </div>

                            {/* Column 2: Inventory */}
                            <div className="lg:col-span-8 flex flex-col bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden h-fit">
                                <div className="p-4 border-b border-gray-100 flex items-center justify-between">
                                    <div className="flex space-x-4">
                                        <h3 className="text-sm font-bold border-b-2 border-blue-500 pb-4 -mb-[17px]">Sản phẩm ({products.length})</h3>
                                    </div>
                                    <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg px-2 py-1">
                                        <Search size={14} className="text-gray-400" />
                                        <input type="text" placeholder="Tìm sản phẩm..." className="bg-transparent text-xs px-2 focus:outline-none w-32" />
                                    </div>
                                </div>
                                <div className="flex-1 overflow-auto max-h-[600px]">
                                    <table className="w-full text-left">
                                        <thead className="bg-gray-50 sticky top-0 z-10 shadow-[0_1px_0_rgba(243,244,246,1)]">
                                            <tr>
                                                <th className="p-3 pl-4 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Sản phẩm</th>
                                                <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Giá ($)</th>
                                                <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Kho</th>
                                                <th className="p-3 pr-4 text-[11px] font-bold text-gray-400 uppercase tracking-wider text-right">Hành động</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {products.length === 0 ? (
                                                <tr>
                                                    <td colSpan={4} className="p-8 text-center text-gray-400 text-sm">
                                                        Không có sản phẩm nào.
                                                    </td>
                                                </tr>
                                            ) : products.map(product => (
                                                <tr key={product.id} className="hover:bg-gray-50 cursor-pointer group">
                                                    <td className="p-3 pl-4 flex items-center">
                                                        <div className="w-10 h-10 bg-gray-100 border border-gray-200 rounded mr-3 flex items-center justify-center text-gray-400 shrink-0">
                                                            <Package size={20} />
                                                        </div>
                                                        <div className="min-w-0">
                                                            <p className="text-sm font-semibold text-gray-800 truncate">{product.name}</p>
                                                            <p className="text-[11px] text-gray-400 truncate">{product.description || "No description provided."}</p>
                                                        </div>
                                                    </td>
                                                    <td className="p-3 text-sm font-mono text-gray-700 whitespace-nowrap">{Number(product.price).toFixed(2)}</td>
                                                    <td className="p-3 text-sm text-gray-600 font-mono">
                                                        <span className={`px-2 py-0.5 text-[10px] rounded font-bold uppercase whitespace-nowrap ${product.stock && product.stock.length > 0 ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>
                                                            {product.stock && product.stock.length > 0 ? `Còn ${product.stock.length}` : 'Hết hàng'}
                                                        </span>
                                                    </td>
                                                    <td className="p-3 pr-4 text-right">
                                                        <div className="flex items-center justify-end space-x-2">
                                                            <div className="relative overflow-hidden inline-block group/btn cursor-pointer px-2 py-1 bg-green-50 text-green-600 hover:bg-green-100 rounded text-[11px] font-bold uppercase transition flex items-center space-x-1" onClick={e => e.stopPropagation()}>
                                                                <Upload size={12} />
                                                                <span>Nhập Excel</span>
                                                                <input 
                                                                    type="file" 
                                                                    accept=".xlsx, .xls, .csv" 
                                                                    onChange={(e) => handleStockUpload(e, product.id)}
                                                                    className="absolute inset-0 opacity-0 cursor-pointer text-[0]" 
                                                                />
                                                            </div>
                                                            <button 
                                                                onClick={(e) => { e.stopPropagation(); deleteProduct(product.id); }}
                                                                className="px-2 py-1 bg-red-50 text-red-600 hover:bg-red-100 rounded text-[11px] font-bold uppercase transition"
                                                            >
                                                                Xóa
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'orders' && (
                        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-white">
                                <h3 className="text-sm font-bold border-b-2 border-blue-500 pb-4 -mb-[17px]">Lịch sử Đơn hàng</h3>
                                <div className="flex gap-2">
                                     <button onClick={() => window.open('/api/export/orders', '_blank')} className="text-[11px] flex items-center font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded transition-colors whitespace-nowrap">
                                        Xuất File (CSV)
                                     </button>
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left">
                                    <thead className="bg-gray-50 sticky top-0 z-10 shadow-[0_1px_0_rgba(243,244,246,1)]">
                                        <tr>
                                            <th className="p-3 pl-4 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Mã ĐH / Mã CK</th>
                                            <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Customer</th>
                                            <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Product</th>
                                            <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Amount</th>
                                            <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider text-right pr-4">Trạng thái</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {orders.length === 0 ? (
                                            <tr>
                                                <td colSpan={5} className="p-8 text-center text-gray-400 text-sm">
                                                    Không có đơn hàng mới nào.
                                                </td>
                                            </tr>
                                        ) : orders.slice().reverse().map(order => (
                                            <tr key={order.id} className="hover:bg-gray-50 transition-colors">
                                                <td className="p-3 pl-4 font-mono text-[11px] font-bold text-blue-600">{order.id}</td>
                                                <td className="p-3">
                                                    <div className="font-semibold text-sm text-gray-800">{order.customer}</div>
                                                    {order.username && (
                                                        <div className="text-[11px] text-gray-400">@{order.username}</div>
                                                    )}
                                                    <div className="text-[9px] text-gray-400">{new Date(order.date).toLocaleString()}</div>
                                                </td>
                                                <td className="p-3 text-sm text-gray-700">{order.productName}</td>
                                                <td className="p-3 font-bold text-gray-800 text-sm font-mono">
                                                    ${Number(order.price).toFixed(2)}
                                                </td>
                                                <td className="p-3 pr-4 text-right">
                                                    {order.status === 'Completed' ? (
                                                        <div className="flex flex-col items-end gap-1">
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-green-100 text-green-700 text-[10px] rounded font-bold uppercase whitespace-nowrap">
                                                                <CheckCircle2 size={12}/> Hoàn Thành
                                                            </span>
                                                            {order.deliveredAccount && (
                                                                <span className="text-[9px] text-gray-500 max-w-[120px] truncate" title={order.deliveredAccount}>
                                                                    Acc: {order.deliveredAccount}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : order.status === 'Paid' ? (
                                                        <div className="flex flex-col items-end gap-1.5">
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-100 text-blue-700 text-[10px] rounded font-bold uppercase whitespace-nowrap">
                                                                <CheckCircle2 size={12}/> Đã Thanh Toán
                                                            </span>
                                                            <button 
                                                                onClick={() => updateOrderStatus(order.id, 'Paid')}
                                                                className="text-[10px] font-medium text-blue-600 hover:text-blue-800 hover:underline border border-blue-200 px-2 py-1 rounded bg-blue-50"
                                                            >
                                                                Gửi Tài Khoản
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex flex-col items-end gap-1.5">
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-100 text-amber-700 text-[10px] rounded font-bold uppercase whitespace-nowrap">
                                                                <Clock size={12}/> Chờ Thanh Toán
                                                            </span>
                                                            <button 
                                                                onClick={() => updateOrderStatus(order.id, 'Paid')}
                                                                className="text-[10px] font-medium text-blue-600 hover:text-blue-800 hover:underline"
                                                            >
                                                                (Xác nhận / Giao Hàng)
                                                            </button>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                    
                    {activeTab === 'chat' && (
                        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden flex h-[600px]">
                            {/* Chat List */}
                            <div className="w-1/3 border-r border-gray-100 flex flex-col bg-gray-50/50 min-w-[200px]">
                                <div className="p-4 border-b border-gray-200">
                                    <h3 className="text-sm font-bold text-gray-800">Khách hàng</h3>
                                </div>
                                <div className="flex-1 overflow-y-auto">
                                    {chats.length === 0 ? (
                                         <div className="p-6 text-center text-sm text-gray-400">
                                             Chưa có khách hàng nào nhắn tin.
                                         </div>
                                    ) : chats.map(chat => (
                                        <div 
                                            key={chat.chatId} 
                                            onClick={() => handleSelectChat(chat.chatId)}
                                            className={`p-3 border-b border-gray-100 cursor-pointer transition-colors relative ${selectedChat === chat.chatId ? 'bg-blue-50' : 'hover:bg-gray-100'}`}
                                        >
                                            <div className="flex justify-between items-start mb-1">
                                                <div className="font-semibold text-sm text-gray-800 truncate pr-4">{chat.name} {chat.username && <span className="text-xs font-normal text-gray-500">@{chat.username}</span>}</div>
                                                {chat.messages.length > 0 && (
                                                    <div className="text-[10px] text-gray-400 whitespace-nowrap">
                                                        {new Date(chat.messages[chat.messages.length-1].time).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                                    </div>
                                                )}
                                            </div>
                                            {chat.messages.length > 0 && (
                                                <div className="text-xs text-gray-500 truncate">
                                                    {chat.messages[chat.messages.length-1].sender === 'admin' ? 'Bạn: ' : ''}
                                                    {chat.messages[chat.messages.length-1].text}
                                                </div>
                                            )}
                                            {chat.unread > 0 && selectedChat !== chat.chatId && (
                                                <div className="absolute right-3 top-8 bg-red-500 text-white text-[10px] w-5 h-5 flex items-center justify-center rounded-full font-bold">
                                                    {chat.unread}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                            
                            {/* Chat Area */}
                            <div className="w-2/3 flex flex-col bg-white">
                                {selectedChat ? (() => {
                                    const chat = chats.find(c => c.chatId === selectedChat);
                                    if (!chat) return null;
                                    return (
                                        <>
                                            <div className="p-4 border-b border-gray-200 bg-white flex justify-between items-center z-10 shrink-0">
                                                <h3 className="font-bold text-gray-800">{chat.name}</h3>
                                                <span className="text-xs text-gray-500">ID: {chat.chatId}</span>
                                            </div>
                                            
                                            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50">
                                                {chat.messages.map((msg, i) => (
                                                    <div key={i} className={`flex ${msg.sender === 'admin' ? 'justify-end' : 'justify-start'}`}>
                                                        <div className={`max-w-[70%] rounded-2xl px-4 py-2 text-sm shadow-sm ${
                                                            msg.sender === 'admin' 
                                                                ? 'bg-blue-600 text-white rounded-tr-sm' 
                                                                : 'bg-white border border-gray-200 text-gray-800 rounded-tl-sm'
                                                        }`}>
                                                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                                                            <div className={`text-[9px] mt-1 text-right ${msg.sender === 'admin' ? 'text-blue-200' : 'text-gray-400'}`}>
                                                                {new Date(msg.time).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                                <div ref={chatBottomRef} />
                                            </div>
                                            
                                            <div className="p-3 border-t border-gray-200 bg-white shrink-0">
                                                <form onSubmit={sendReply} className="flex gap-2">
                                                    <input 
                                                        value={replyText}
                                                        onChange={e => setReplyText(e.target.value)}
                                                        placeholder="Nhắn tin cho khách hàng..."
                                                        className="flex-1 bg-gray-50 border border-gray-200 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all"
                                                    />
                                                    <button 
                                                        type="submit"
                                                        disabled={!replyText.trim()}
                                                        className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0 shadow-sm"
                                                    >
                                                        <Send size={16} className="-ml-1" />
                                                    </button>
                                                </form>
                                            </div>
                                        </>
                                    );
                                })() : (
                                    <div className="flex-1 flex flex-col items-center justify-center text-gray-400 space-y-3 p-6 text-center">
                                        <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center border border-gray-100 shadow-inner">
                                            <MessageSquare size={24} className="text-gray-300"/>
                                        </div>
                                        <p className="text-sm">Chọn một đoạn chat để bắt đầu</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'admins' && currentUser?.role === 'super_admin' && (
                        <div className="grid lg:grid-cols-12 gap-6">
                            <div className="lg:col-span-4 flex flex-col space-y-6">
                                <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
                                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-4">Thêm Admin Phụ</h3>
                                    <form onSubmit={addAdmin} className="space-y-4">
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Telegram ID (Tài khoản)</label>
                                            <input 
                                                required
                                                value={newAdminUsername}
                                                onChange={e => setNewAdminUsername(e.target.value.trim())}
                                                className="w-full text-sm bg-gray-50 border border-gray-200 rounded px-3 py-2 text-gray-600 focus:outline-none focus:border-blue-500 transition-colors"
                                                placeholder="VD: 123456789 (Xem trong @userinfobot)"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs text-gray-500 mb-1">Mật khẩu</label>
                                            <input 
                                                required
                                                type="password"
                                                value={newAdminPassword}
                                                onChange={e => setNewAdminPassword(e.target.value)}
                                                className="w-full text-sm bg-gray-50 border border-gray-200 rounded px-3 py-2 text-gray-600 focus:outline-none focus:border-blue-500 transition-colors font-mono"
                                                placeholder="••••••••"
                                            />
                                        </div>
                                        <button 
                                            type="submit"
                                            className="w-full py-2 bg-blue-600 flex items-center justify-center gap-2 text-white rounded text-sm font-medium hover:bg-blue-700 transition"
                                        >
                                            <Plus size={16} /> Thêm Admin
                                        </button>
                                    </form>
                                </section>
                            </div>

                            <div className="lg:col-span-8 flex flex-col bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden h-fit">
                                <div className="p-4 border-b border-gray-100 flex items-center justify-between">
                                    <h3 className="text-sm font-bold border-b-2 border-blue-500 pb-4 -mb-[17px]">Danh sách Admin ({adminsList.length})</h3>
                                </div>
                                <div className="flex-1 overflow-auto max-h-[600px]">
                                    <table className="w-full text-left">
                                        <thead className="bg-gray-50 sticky top-0 z-10">
                                            <tr>
                                                <th className="p-3 pl-4 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Tài khoản / Telegram ID</th>
                                                <th className="p-3 text-[11px] font-bold text-gray-400 uppercase tracking-wider">Quyền</th>
                                                <th className="p-3 pr-4 text-[11px] font-bold text-gray-400 uppercase tracking-wider text-right">Hành động</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {adminsList.map(admin => (
                                                <tr key={admin.id} className="hover:bg-gray-50">
                                                    <td className="p-3 pl-4 flex items-center">
                                                        <div className="w-8 h-8 bg-blue-100 rounded mr-3 flex items-center justify-center text-blue-600 font-bold shrink-0 uppercase">
                                                            {admin.username.charAt(0)}
                                                        </div>
                                                        <span className="text-sm font-semibold text-gray-800">{admin.username}</span>
                                                    </td>
                                                    <td className="p-3">
                                                        <span className={`text-[10px] uppercase font-bold px-2 py-1 rounded ${admin.role === 'super_admin' ? 'bg-purple-100 text-purple-700' : 'bg-gray-100 text-gray-600'}`}>
                                                            {admin.role === 'super_admin' ? 'Super Admin' : 'Sub Admin'}
                                                        </span>
                                                    </td>
                                                    <td className="p-3 pr-4 text-right">
                                                        {admin.role !== 'super_admin' && (
                                                            <button 
                                                                onClick={() => {
                                                                    if (confirm(`Bạn có chắc muốn kick ${admin.username}?`)) {
                                                                        deleteAdmin(admin.id);
                                                                    }
                                                                }}
                                                                className="px-2 py-1 bg-red-50 text-red-600 hover:bg-red-100 rounded text-[11px] font-bold uppercase transition"
                                                            >
                                                                Kick
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'settings' && (
                        <div className="max-w-2xl mx-auto space-y-6">
                            <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 flex flex-col space-y-6">
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">Thiết lập Thông tin Thanh toán</h2>
                                    <p className="text-sm text-gray-500 mt-1">Thông tin này sẽ được gửi cho khách hàng trên Telegram khi họ đặt hàng (Chuyển khoản thủ công).</p>
                                </div>
                                
                                <form onSubmit={saveBankConfig} className="space-y-5">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Tên Ngân hàng / Ví điện tử</label>
                                        <input 
                                            required
                                            value={bankConfig.bankName}
                                            onChange={e => setBankConfig({...bankConfig, bankName: e.target.value})}
                                            className="w-full text-sm bg-gray-50 border border-gray-200 rounded-lg px-4 py-2.5 text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
                                            placeholder="MBBank, Momo, Vietcombank..."
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Số tài khoản</label>
                                        <input 
                                            required
                                            value={bankConfig.accountNumber}
                                            onChange={e => setBankConfig({...bankConfig, accountNumber: e.target.value})}
                                            className="w-full text-sm bg-gray-50 border border-gray-200 rounded-lg px-4 py-2.5 text-gray-800 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
                                            placeholder="0123456789"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Tên chủ tài khoản</label>
                                        <input 
                                            required
                                            value={bankConfig.accountName}
                                            onChange={e => setBankConfig({...bankConfig, accountName: e.target.value.toUpperCase()})}
                                            className="w-full text-sm bg-gray-50 border border-gray-200 rounded-lg px-4 py-2.5 text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors uppercase"
                                            placeholder="NGUYEN VAN A"
                                        />
                                    </div>
                                    
                                    <div className="pt-2">
                                        <button 
                                            type="submit"
                                            disabled={bankConfigSaving}
                                            className="px-6 py-2.5 bg-blue-600 flex items-center justify-center gap-2 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition shadow-sm disabled:opacity-50"
                                        >
                                            {bankConfigSaving ? 'Đang lưu...' : 'Lưu Thay Đổi'}
                                        </button>
                                    </div>
                                </form>
                            </section>

                            <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 flex flex-col space-y-4">
                                <div>
                                    <h2 className="text-lg font-bold text-gray-800">Tự động hoá với SePay/Casso</h2>
                                    <p className="text-sm text-gray-500 mt-1">Để tự động xác nhận đơn hàng khi khách chuyển khoản, bạn có thể cấu hình Webhook trên các nền tảng như SePay hoặc Casso.</p>
                                </div>
                                <div className="bg-blue-50 border border-blue-100 rounded-lg p-4">
                                    <p className="text-sm font-medium text-blue-800 mb-2">Webhook URL của bạn:</p>
                                    <div className="flex items-center space-x-2">
                                        <code className="flex-1 bg-white border border-blue-200 px-3 py-2 rounded text-sm font-mono text-blue-900 select-all overflow-x-auto">
                                            {window.location.origin}/api/webhook/bank
                                        </code>
                                    </div>
                                    <p className="text-xs text-blue-700 mt-3">Copy URL trên và dán vào phần cấu hình Webhook của SePay/Casso. Hệ thống sẽ quét nội dung chuyển khoản để tự động chuyển đơn sang trạng thái Đã Thanh Toán và thông báo trên Telegram.</p>
                                </div>
                            </section>
                        </div>
                    )}
                </div>
            </main>
        </div>
    </div>
  );
}
