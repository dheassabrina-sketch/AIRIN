import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Activity, ArrowDownUp, ArrowRight, BadgeCheck, Bell, Check, ChevronDown,
  CircleHelp, ClipboardList, Clock3, CreditCard, Droplets, Filter, LayoutDashboard, LogOut,
  MapPin, Menu, Minus, Package, Plus, Search, ShieldCheck, ShoppingBag,
  ShoppingCart, Store, Truck, Users, Wallet, X, Zap, Star, Banknote,
} from 'lucide-react';
import { api } from './api.js';

const money = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
}).format(value || 0);

const navItems = [
  { id: 'home', label: 'Beranda', icon: LayoutDashboard },
  { id: 'explore', label: 'Cari Air', icon: Search },
  { id: 'compare', label: 'Bandingkan', icon: ArrowDownUp },
  { id: 'orders', label: 'Pesanan', icon: ClipboardList, auth: true },
];

const SUPPLIER_CATEGORIES = [
  'Semua',
  'Depot Air',
  'Toko Air Kemasan',
  'Penyedia Air Bersih',
  'Penyedia Air Tangki',
  'Campuran',
];

const PACKAGED_WATER_SUPPLIER_IDS = new Set([1, 3, 5, 7, 9]);

const PAYMENT_OPTIONS = [
  { id: 'COD', label: 'COD', desc: 'Bayar di tempat', icon: Banknote },
  { id: 'Bank Transfer', label: 'Transfer Bank', desc: 'Virtual / Rekening', icon: CreditCard },
  { id: 'E-Wallet', label: 'E-Wallet', desc: 'QRIS / Dana / OVO', icon: Wallet },
];

const INITIAL_AUTH_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'customer',
  supplierName: '',
  supplierType: 'Campuran',
  supplierAddress: '',
};

const DEFAULT_USER_LOCATION = {
  lat: -1.8605,
  lng: 106.1155,
  label: 'Pusat Kota Sungailiat',
};

function getProductWaterSource(product) {
  if (!product) return 'Air bersih & suplai terfilter';
  if (product.waterSource) return product.waterSource;

  const text = `${product.category || ''} ${product.name || ''} ${product.unit || ''}`.toLowerCase();
  if (text.includes('ro') || text.includes('isi ulang')) {
    return 'Air baku terfilter & proses Reverse Osmosis (RO)';
  }
  if (text.includes('tangki')) {
    return 'Sumur bor / sumber air bersih terfilter (armada tangki)';
  }
  if (text.includes('kemasan') || text.includes('segel') || text.includes('botol') || text.includes('dus')) {
    return 'Sumber air terlindungi & filtrasi higienis bersegel';
  }
  if (text.includes('air bersih')) {
    return 'Sumur bor / jaringan air bersih terfilter';
  }
  return 'Sumber air bersih & depot filtrasi lokal';
}

function getSupplierWaterSources(supplier, supplierProducts = []) {
  const list = [];
  for (const prod of supplierProducts) {
    const src = getProductWaterSource(prod);
    if (!list.includes(src)) list.push(src);
  }
  if (!list.length) {
    list.push('Sumur bor / air baku terfilter & suplai lokal');
  }
  return list;
}

function getSupplierServices(supplier, products = []) {
  const services = ['Depot Air', 'Penyedia Air Bersih', 'Penyedia Air Tangki'];
  const supplierProducts = products.filter((p) => Number(p.supplierId) === Number(supplier.id));
  const hasPackagedProduct = supplierProducts.some((p) => {
    const label = `${p.category} ${p.name} ${p.unit}`.toLowerCase();
    return label.includes('kemasan') || label.includes('dus') || label.includes('botol') || label.includes('segel');
  });

  if (
    hasPackagedProduct ||
    supplier.category === 'Toko Air Kemasan' ||
    PACKAGED_WATER_SUPPLIER_IDS.has(Number(supplier.id))
  ) {
    services.push('Toko Air Kemasan');
  }

  return services;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getSupplierCoords(supplier, index) {
  const lat = Number(supplier?.latitude ?? supplier?.lat);
  const lng = Number(supplier?.longitude ?? supplier?.lng);

  if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
    return { lat, lng, hasDbCoords: true };
  }

  const fallbackCoords = [
    [-1.8758433, 106.1156561],
    [-1.8598112, 106.0759238],
    [-1.8693802, 106.0579532],
    [-1.8842130, 106.0774415],
    [-1.8661490, 106.0439544],
    [-1.8918755, 106.0739618],
    [-1.8903398, 106.0709715],
    [-1.8491073, 105.8227743],
    [-1.8832033, 106.1125000],
  ];
  const [fLat, fLng] = fallbackCoords[index % fallbackCoords.length];
  return { lat: fLat, lng: fLng, hasDbCoords: false };
}

function App() {
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState('home');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua');
  const [viewMap, setViewMap] = useState(true);
  const [userLocation, setUserLocation] = useState(DEFAULT_USER_LOCATION);
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState(INITIAL_AUTH_FORM);
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('airin-user') || 'null'); } catch { return null; }
  });
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkout, setCheckout] = useState({
    method: 'Delivery',
    paymentMethod: 'COD',
    address: 'Jl. Kenanga No. 12, Sungailiat',
  });
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [supplierSummary, setSupplierSummary] = useState(null);
  const [adminSummary, setAdminSummary] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);

  async function loadMarketplace() {
    setLoading(true);
    setError('');
    try {
      const [supplierData, productData] = await Promise.all([api('/suppliers'), api('/products')]);
      setSuppliers(supplierData.items);
      setProducts(productData.items);
    } catch (loadError) {
      setError(`${loadError.message} Pastikan backend berjalan di port 3000.`);
    } finally {
      setLoading(false);
    }
  }

  async function loadOrders() {
    if (!user) return;
    try {
      const result = await api('/orders');
      setOrders(result.items);
    } catch (loadError) { setNotice(loadError.message); }
  }

  useEffect(() => { loadMarketplace(); }, []);
  useEffect(() => { loadOrders(); }, [user]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  function requestCurrentLocation() {
    if (!navigator.geolocation) {
      setNotice('Browser tidak mendukung geolokasi, memakai titik awal Sungailiat.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Lokasi GPS saat ini',
        });
        setNotice('Titik lokasi Kamu diperbarui dari GPS.');
      },
      () => {
        setUserLocation(DEFAULT_USER_LOCATION);
        setNotice('Izin lokasi belum aktif, memakai titik awal Sungailiat.');
      }
    );
  }

  const suppliersWithDistance = useMemo(() => (
    suppliers
      .map((supplier, index) => {
        const coords = getSupplierCoords(supplier, index);
        const distance = distanceKm(userLocation.lat, userLocation.lng, coords.lat, coords.lng);
        return { ...supplier, _coords: coords, _distance: distance };
      })
      .sort((a, b) => a._distance - b._distance)
  ), [suppliers, userLocation]);

  const supplierNameMap = useMemo(() => {
    const map = new Map();
    suppliers.forEach((s) => map.set(Number(s.id), s.name));
    return map;
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => suppliersWithDistance.filter((supplier) => {
    const services = getSupplierServices(supplier, products);
    const text = `${supplier.name} ${supplier.category} ${services.join(' ')} ${supplier.address || ''}`.toLowerCase();
    const matchesQuery = text.includes(query.toLowerCase());
    if (!matchesQuery) return false;
    if (category === 'Semua' || category === 'Campuran') return true;
    return services.includes(category);
  }), [suppliersWithDistance, products, query, category]);

  const filteredProducts = useMemo(() => products.filter((product) => {
    const supplierName = supplierNameMap.get(Number(product.supplierId)) || '';
    return `${product.name} ${product.size} ${supplierName}`.toLowerCase().includes(query.toLowerCase());
  }), [products, supplierNameMap, query]);

  const cartSupplier = cart.length ? suppliers.find((item) => item.id === cart[0].supplierId) : null;

  function addToCart(product) {
    if (cart.length && cart[0].supplierId !== product.supplierId) {
      if (!window.confirm('Keranjang hanya bisa berisi produk dari satu supplier. Ganti isi keranjang?')) return;
      setCart([]);
    }
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if (existing) return current.map((item) => item.id === product.id
        ? { ...item, quantity: Math.min(item.quantity + 1, product.stock) } : item);
      return [...current, { ...product, quantity: 1 }];
    });
    setNotice(`${product.name} ditambahkan ke keranjang`);
  }

  function changeQuantity(productId, delta) {
    setCart((current) => current.map((item) => item.id === productId
      ? { ...item, quantity: Math.max(0, Math.min(item.stock, item.quantity + delta)) } : item)
      .filter((item) => item.quantity > 0));
  }

  async function submitAuth(event) {
    event.preventDefault();
    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const result = await api(endpoint, { method: 'POST', body: JSON.stringify(authForm) });
      localStorage.setItem('airin-token', result.token);
      localStorage.setItem('airin-user', JSON.stringify(result.user));
      setUser(result.user);
      setAuthOpen(false);
      setAuthForm(INITIAL_AUTH_FORM);
      if (authMode === 'register' && result.user.role === 'supplier') {
        await loadMarketplace();
      }
      setNotice(`Selamat datang, ${result.user.name}`);
    } catch (authError) { setNotice(authError.message); }
  }

  function signOut() {
    localStorage.removeItem('airin-token');
    localStorage.removeItem('airin-user');
    setUser(null);
    setOrders([]);
    setPage('home');
    setNotice('Kamu sudah keluar');
  }

  async function submitOrder(event) {
    event.preventDefault();
    if (!user) { setCheckoutOpen(false); setAuthOpen(true); return; }
    try {
      await api('/orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: cart[0].supplierId,
          items: cart.map((item) => ({ productId: item.id, quantity: item.quantity })),
          method: checkout.method,
          paymentMethod: checkout.paymentMethod,
          address: checkout.address,
        }),
      });
      setCart([]);
      setCheckoutOpen(false);
      setPage('orders');
      await loadOrders();
      await loadMarketplace();
      setNotice('Pesanan & pembayaran berhasil dicatat!');
    } catch (orderError) { setNotice(orderError.message); }
  }

  async function openDashboard() {
    if (!user) { setAuthOpen(true); return; }
    if (user.role === 'supplier') {
      try { setSupplierSummary(await api('/supplier/summary')); setPage('supplier'); }
      catch (dashboardError) { setNotice(dashboardError.message); }
    } else if (user.role === 'admin') {
      try { setAdminSummary(await api('/admin/summary')); setPage('admin'); }
      catch (dashboardError) { setNotice(dashboardError.message); }
    } else setPage('orders');
  }

  async function refreshRoleDashboard() {
    if (user?.role === 'supplier') setSupplierSummary(await api('/supplier/summary'));
    if (user?.role === 'admin') setAdminSummary(await api('/admin/summary'));
    await loadMarketplace();
  }

  function selectNavigation(id) {
    setPage(id);
    setMobileNav(false);
    setSelectedSupplier(null);
    setSelectedProduct(null);
  }

  const cartButton = (
    <button type="button" onClick={() => setCartOpen(true)} className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-air-200 hover:text-air-700" aria-label="Buka keranjang">
      <ShoppingCart size={19} />
      {cart.length > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-air-600 px-1 text-[10px] font-bold text-white">{cart.reduce((n, item) => n + item.quantity, 0)}</span>}
    </button>
  );

  return (
    <div className="min-h-screen bg-[#f5f9fc]">
      <header className="sticky top-0 z-[500] border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[72px] max-w-[1440px] items-center gap-4 px-4 sm:px-7">
          <button type="button" onClick={() => setMobileNav(!mobileNav)} className="rounded-lg p-2 text-slate-600 lg:hidden" aria-label="Buka navigasi"><Menu size={21} /></button>
          <button type="button" className="flex items-center gap-2.5" onClick={() => selectNavigation('home')}>
            <span className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-air-600 text-white shadow-md shadow-air-600/20"><Droplets size={23} strokeWidth={2.5} /></span>
            <span className="text-left"><span className="block font-display text-[19px] font-extrabold leading-5 tracking-tight text-air-900">AIRIN</span><span className="text-[10px] font-semibold tracking-[.13em] text-slate-400">AIR BERSIH, LEBIH DEKAT</span></span>
          </button>
          <div className="mx-auto hidden w-full max-w-[430px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 md:flex">
            <Search size={17} className="shrink-0 text-slate-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} onFocus={() => setPage('explore')} placeholder="Cari air, depot, tangki, atau kemasan..." className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
            <span className="shrink-0 rounded-md bg-white px-2 py-1 text-[10px] font-medium text-slate-400 shadow-sm"><MapPin size={11} className="mr-1 inline" />Sungailiat</span>
          </div>
          <div className="ml-auto flex items-center gap-2.5">
            {cartButton}
            <button type="button" className="hidden h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 sm:flex" onClick={() => setNotice('Belum ada pemberitahuan baru.')} aria-label="Notifikasi"><Bell size={18} /></button>
            {user ? (
              <div className="group relative">
                <button type="button" onClick={openDashboard} className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-left">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-air-100 text-xs font-bold text-air-700">{user.name.split(' ').map((word) => word[0]).slice(0, 2).join('')}</span>
                  <span className="hidden sm:block"><span className="block max-w-[110px] truncate text-xs font-bold text-slate-700">{user.name}</span><span className="block text-[10px] capitalize text-slate-400">{user.role}</span></span>
                  <ChevronDown size={14} className="hidden text-slate-400 sm:block" />
                </button>
                <div className="invisible absolute right-0 top-full mt-2 w-48 rounded-xl border border-slate-100 bg-white p-1.5 opacity-0 shadow-soft transition group-focus-within:visible group-focus-within:opacity-100">
                  <button type="button" onClick={openDashboard} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-air-50"><LayoutDashboard size={16} />Dashboard</button>
                  <button type="button" onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-rose-600 hover:bg-rose-50"><LogOut size={16} />Keluar</button>
                </div>
              </div>
            ) : <button type="button" onClick={() => setAuthOpen(true)} className="rounded-xl bg-air-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-air-900">Masuk</button>}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1440px]">
        <aside className={`${mobileNav ? 'translate-x-0' : '-translate-x-full'} fixed bottom-0 left-0 top-[72px] z-[450] w-[250px] border-r border-slate-200 bg-white p-5 transition-transform lg:sticky lg:top-[72px] lg:h-[calc(100vh-72px)] lg:translate-x-0`}>
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Menu utama</p>
          <nav className="space-y-1">
            {navItems.filter((item) => !item.auth || user).map((item) => {
              const Icon = item.icon;
              return <button type="button" key={item.id} onClick={() => selectNavigation(item.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition ${page === item.id ? 'bg-air-50 text-air-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}><Icon size={18} strokeWidth={page === item.id ? 2.4 : 1.8} />{item.label}{item.id === 'compare' && <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] text-slate-400">{products.length}</span>}</button>;
            })}
          </nav>
          {user && <><p className="mb-3 mt-8 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Akun saya</p><button type="button" onClick={openDashboard} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-slate-500 hover:bg-slate-50"><Store size={18} />Dashboard {user.role === 'supplier' ? 'Supplier' : user.role === 'admin' ? 'Admin' : 'Customer'}</button></>}
          <div className="absolute bottom-5 left-5 right-5 rounded-2xl bg-gradient-to-br from-air-700 to-[#153b75] p-4 text-white">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-white/15"><CircleHelp size={18} /></div>
            <p className="text-sm font-bold">Butuh bantuan?</p><p className="mt-1 text-[11px] leading-5 text-white/70">Kami siap bantu kebutuhan air kamu.</p>
            <button type="button" onClick={() => setNotice('Pusat bantuan AIRIN siap melayani kamu.')} className="mt-3 flex items-center gap-1 text-xs font-bold">Pusat bantuan <ArrowRight size={13} /></button>
          </div>
        </aside>
        {mobileNav && <button type="button" aria-label="Tutup menu" onClick={() => setMobileNav(false)} className="fixed inset-0 top-[72px] z-[440] bg-slate-900/20 lg:hidden" />}

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-7 sm:py-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-400"><span>Beranda</span><span>/</span><span className="font-semibold capitalize text-slate-600">{page === 'explore' ? 'Cari air' : page === 'compare' ? 'Perbandingan harga' : page}</span></div>
            <div className="flex items-center gap-1.5 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{loading ? 'Menghubungkan...' : 'Terhubung MySQL'}<span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] uppercase tracking-wide">live</span></div>
          </div>
          {error && <div className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"><CircleHelp size={18} className="mt-0.5 shrink-0" /><div><p className="font-bold">Backend belum tersedia</p><p className="mt-1 text-xs">{error}</p></div></div>}

          {page === 'home' && (
            <HomePage
              suppliers={suppliersWithDistance}
              supplierNameMap={supplierNameMap}
              products={products}
              userLocation={userLocation}
              onRequestLocation={requestCurrentLocation}
              onExplore={() => selectNavigation('explore')}
              onSupplier={setSelectedSupplier}
              onSelectProduct={setSelectedProduct}
              onAdd={addToCart}
              onPage={selectNavigation}
            />
          )}
          {page === 'explore' && (
            <ExplorePage
              suppliers={filteredSuppliers}
              supplierNameMap={supplierNameMap}
              allProducts={products}
              products={filteredProducts}
              query={query}
              setQuery={setQuery}
              category={category}
              setCategory={setCategory}
              viewMap={viewMap}
              setViewMap={setViewMap}
              userLocation={userLocation}
              onRequestLocation={requestCurrentLocation}
              onSupplier={setSelectedSupplier}
              onSelectProduct={setSelectedProduct}
              onAdd={addToCart}
            />
          )}
          {page === 'compare' && <ComparePage products={products} suppliers={suppliers} onAdd={addToCart} />}
          {page === 'orders' && <OrdersPage orders={orders} suppliers={suppliers} user={user} onLogin={() => setAuthOpen(true)} />}
          {page === 'supplier' && (
            <SupplierDashboard
              summary={supplierSummary}
              onCreateProduct={async (payload) => {
                try {
                  await api('/products', { method: 'POST', body: JSON.stringify(payload) });
                  await refreshRoleDashboard();
                  setNotice('Produk baru berhasil ditambahkan ke database!');
                  return true;
                } catch (e) {
                  setNotice(e.message);
                  return false;
                }
              }}
              onStock={async (id, stock) => {
                try {
                  await api(`/products/${id}/stock`, { method: 'PATCH', body: JSON.stringify({ stock }) });
                  await refreshRoleDashboard();
                  setNotice('Stok berhasil diperbarui');
                } catch (e) { setNotice(e.message); }
              }}
              onPrice={async (id, price) => {
                try {
                  await api(`/products/${id}/price`, { method: 'PATCH', body: JSON.stringify({ price }) });
                  await refreshRoleDashboard();
                  setNotice('Harga berhasil diperbarui');
                } catch (e) { setNotice(e.message); }
              }}
              onStatus={async (id, status) => {
                try {
                  await api(`/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
                  await refreshRoleDashboard();
                  setNotice('Status pesanan diperbarui');
                } catch (e) { setNotice(e.message); }
              }}
            />
          )}
          {page === 'admin' && <AdminDashboard summary={adminSummary} onToggle={async (id, open) => { try { await api(`/admin/suppliers/${id}`, { method: 'PATCH', body: JSON.stringify({ open }) }); setAdminSummary(await api('/admin/summary')); setNotice('Status supplier diperbarui'); } catch (e) { setNotice(e.message); } }} />}
        </main>
      </div>

      {selectedSupplier && (
        <SupplierModal
          supplier={selectedSupplier}
          services={getSupplierServices(selectedSupplier, products)}
          products={products.filter((item) => item.supplierId === selectedSupplier.id)}
          onClose={() => setSelectedSupplier(null)}
          onAdd={addToCart}
        />
      )}
      {selectedProduct && (
        <ProductModal
          product={selectedProduct}
          supplier={suppliers.find((item) => item.id === selectedProduct.supplierId)}
          onClose={() => setSelectedProduct(null)}
          onAdd={addToCart}
        />
      )}
      {cartOpen && <CartDrawer cart={cart} supplier={cartSupplier} onClose={() => setCartOpen(false)} onQuantity={changeQuantity} onCheckout={() => { setCartOpen(false); setCheckoutOpen(true); }} />}
      {checkoutOpen && <CheckoutModal cart={cart} supplier={cartSupplier} checkout={checkout} setCheckout={setCheckout} onClose={() => setCheckoutOpen(false)} onSubmit={submitOrder} />}
      {authOpen && <AuthModal mode={authMode} setMode={setAuthMode} form={authForm} setForm={setAuthForm} onClose={() => setAuthOpen(false)} onSubmit={submitAuth} />}
      {notice && <div className="fixed bottom-5 right-5 z-[700] flex max-w-sm items-center gap-3 rounded-xl bg-air-900 px-4 py-3 text-sm font-medium text-white shadow-xl"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300"><Check size={15} /></span>{notice}<button type="button" onClick={() => setNotice('')} className="ml-2 text-white/60 hover:text-white" aria-label="Tutup"><X size={15} /></button></div>}
      <footer className="border-t border-slate-200 bg-white py-4 text-center text-[11px] text-slate-400">AIRIN · Sungailiat, Kabupaten Bangka · Terhubung ke Database MySQL (airin_db_v21)</footer>
    </div>
  );
}

function SectionTitle({ eyebrow, title, action, onAction }) {
  return <div className="mb-4 flex items-end justify-between gap-3"><div>{eyebrow && <p className="mb-1 text-[10px] font-bold uppercase tracking-[.18em] text-air-600">{eyebrow}</p>}<h2 className="font-display text-lg font-extrabold tracking-tight text-air-900 sm:text-xl">{title}</h2></div>{action && <button type="button" onClick={onAction} className="flex shrink-0 items-center gap-1 text-xs font-bold text-air-700 hover:text-air-900">{action}<ArrowRight size={14} /></button>}</div>;
}

function HomePage({ suppliers, supplierNameMap, products, userLocation, onRequestLocation, onExplore, onSupplier, onSelectProduct, onAdd, onPage }) {
  const featured = useMemo(() => {
    const seen = new Set();
    const diverse = [];
    for (const item of products) {
      const key = (item.name || '').trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        diverse.push(item);
      }
      if (diverse.length === 4) break;
    }
    return diverse.length ? diverse : products.slice(0, 4);
  }, [products]);

  return (
    <div className="mx-auto max-w-[1120px]">
      <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#075d8d] via-[#087bb1] to-[#25a8c9] px-6 py-8 text-white shadow-soft sm:px-10 sm:py-10">
        <div className="relative z-10 max-w-[610px]">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-semibold">
            <MapPin size={13} />Sungailiat, Kabupaten Bangka
          </div>
          <h1 className="font-display text-[30px] font-extrabold leading-[1.13] tracking-tight sm:text-[42px]">
            Air bersih untuk semua,<br />
            <span className="text-cyan-200">lebih dekat dari rumah.</span>
          </h1>
          <p className="mt-4 max-w-[480px] text-sm leading-6 text-white/80">
            Temukan depot air, penyedia air bersih, air tangki, dan air kemasan di sekitar kamu. Klik titik peta, toko, atau produk untuk lihat detailnya.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={onExplore} className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#075d8d] shadow-lg transition hover:-translate-y-0.5">
              <Search size={17} />Cari kebutuhan air <ArrowRight size={15} />
            </button>
            <button type="button" onClick={() => onPage('compare')} className="rounded-xl border border-white/30 bg-white/10 px-4 py-3 text-sm font-semibold text-white hover:bg-white/20">
              Bandingkan harga
            </button>
          </div>
          <div className="mt-7 flex flex-wrap gap-5 text-[11px] font-medium text-white/80">
            <span className="flex items-center gap-1.5"><ShieldCheck size={15} className="text-cyan-200" />Supplier terverifikasi</span>
            <span className="flex items-center gap-1.5"><Truck size={15} className="text-cyan-200" />Delivery & pickup</span>
            <span className="flex items-center gap-1.5"><Zap size={15} className="text-cyan-200" />Pesan cepat</span>
          </div>
        </div>
      </section>

      <section className="mt-9">
        <SectionTitle
          eyebrow="Visualisasi geospasial"
          title="Peta persebaran terdekat"
          action="Buka peta penuh"
          onAction={onExplore}
        />
        <LeafletExploreMap
          suppliers={suppliers}
          userLocation={userLocation}
          onRequestLocation={onRequestLocation}
          onSelectSupplier={onSupplier}
          heightClass="h-[320px]"
        />
      </section>

      <section className="mt-9">
        <SectionTitle eyebrow="Terdekat dari kamu" title="Supplier terdekat" action="Lihat semua" onAction={onExplore} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {suppliers.slice(0, 4).map((supplier) => (
            <SupplierCard
              key={supplier.id}
              supplier={supplier}
              services={getSupplierServices(supplier, products)}
              distanceLabel={`${supplier._distance.toFixed(1)} km`}
              onClick={() => onSupplier(supplier)}
            />
          ))}
        </div>
      </section>

      <section className="mt-9">
        <SectionTitle eyebrow="Pilihan warga Sungailiat" title="Produk & layanan populer" action="Jelajahi katalog" onAction={onExplore} />
        {featured.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {featured.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                supplierName={supplierNameMap.get(Number(product.supplierId))}
                onSelect={() => onSelectProduct(product)}
                onAdd={onAdd}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="Belum ada produk di database" text="Tambahkan data ke tabel water_products dan product_variants di phpMyAdmin." />
        )}
      </section>
    </div>
  );
}

function SupplierCard({ supplier, services = [], distanceLabel, onClick }) {
  const hasPackaged = services.includes('Toko Air Kemasan');
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-air-200 hover:shadow-soft"
    >
      <div className="flex items-center gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white"
          style={{ background: supplier.color }}
        >
          {supplier.initials}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-bold text-slate-800">{supplier.name}</p>
            <BadgeCheck size={15} className="shrink-0 text-air-500" />
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">Depot</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">Air Bersih</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">Tangki</span>
            {hasPackaged && (
              <span className="rounded bg-cyan-50 px-1.5 py-0.5 text-[9px] font-semibold text-air-700">Kemasan</span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
        <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${supplier.open ? 'text-emerald-600' : 'text-slate-400'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${supplier.open ? 'bg-emerald-500' : 'bg-slate-300'}`} />
          {supplier.open ? 'Buka' : 'Tutup'}
        </span>
        <span className="flex items-center gap-2 text-[11px] font-bold text-air-700">
          {distanceLabel && <span className="rounded-full bg-air-50 px-2 py-0.5 text-[10px] text-air-700">{distanceLabel}</span>}
          <span className="group-hover:underline">Detail <ArrowRight size={11} className="ml-0.5 inline" /></span>
        </span>
      </div>
    </button>
  );
}

function ProductCard({ product, supplierName, onSelect, onAdd }) {
  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
      className="group cursor-pointer rounded-2xl border border-slate-100 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-air-200 hover:shadow-soft"
    >
      <div className="mb-3 flex h-24 items-center justify-center rounded-xl bg-gradient-to-br from-air-50 to-cyan-100/70">
        <Droplets size={36} className="text-air-600/75" />
      </div>
      <p className="truncate text-sm font-bold text-slate-800">{product.name}</p>
      <p className="mt-0.5 truncate text-[11px] text-slate-400">{supplierName || `Supplier #${product.supplierId}`}</p>
      <p className="mt-2 font-display text-base font-extrabold text-air-800">
        {money(product.price)}{' '}
        <span className="font-sans text-[10px] font-medium text-slate-400">/{product.unit}</span>
      </p>
      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
        <span className="text-[11px] font-medium text-slate-400 group-hover:text-air-700">Lihat detail</span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onAdd(product); }}
          disabled={product.stock < 1}
          className="flex items-center gap-1 rounded-lg bg-air-50 px-3 py-1.5 text-[11px] font-bold text-air-700 hover:bg-air-100 disabled:opacity-40"
        >
          <Plus size={13} />Tambah
        </button>
      </div>
    </div>
  );
}

function LeafletExploreMap({
  suppliers,
  userLocation,
  onRequestLocation,
  onSelectSupplier,
  heightClass = 'h-[420px]',
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return undefined;

    const map = L.map(mapContainerRef.current, {
      center: [userLocation.lat, userLocation.lng],
      zoom: 12,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    return () => {
      group.clearLayers();
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const userIcon = L.divIcon({
      className: 'airin-user-marker',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <span style="background:#0f172a;color:#fff;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.25);margin-bottom:3px;">Kamu</span>
        <span style="width:16px;height:16px;border-radius:999px;background:#ef4444;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3);"></span>
      </div>`,
      iconSize: [0, 0],
    });

    L.marker([userLocation.lat, userLocation.lng], { icon: userIcon, zIndexOffset: 1000 })
      .bindPopup(`<strong>Titik Kamu</strong><br/>${userLocation.label}`)
      .addTo(group);

    L.circle([userLocation.lat, userLocation.lng], {
      radius: 5000,
      color: '#0284c7',
      fillColor: '#38bdf8',
      fillOpacity: 0.08,
      weight: 1.5,
      dashArray: '4 4',
    }).addTo(group);

    const nearBounds = [[userLocation.lat, userLocation.lng]];

    suppliers.forEach((supplier, index) => {
      const coords = supplier._coords || getSupplierCoords(supplier, index);
      const distVal = typeof supplier._distance === 'number'
        ? supplier._distance
        : distanceKm(userLocation.lat, userLocation.lng, coords.lat, coords.lng);
      const km = distVal.toFixed(1);

      if (distVal < 50) {
        nearBounds.push([coords.lat, coords.lng]);
      }

      const supplierIcon = L.divIcon({
        className: 'airin-supplier-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div style="width:34px;height:34px;border-radius:999px;background:${supplier.color || '#0284c7'};color:#fff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 4px 10px rgba(15,23,42,.25);">${supplier.initials || 'SP'}</div>
          <span style="margin-top:2px;background:rgba(255,255,255,.95);color:#0f172a;font-size:9px;font-weight:700;padding:1px 6px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.15);">${km} km</span>
        </div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([coords.lat, coords.lng], { icon: supplierIcon })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong>${supplier.name}</strong><br/>
            <span style="color:#64748b;">Depot · Air Bersih · Tangki</span><br/>
            <span style="font-weight:700;color:#0369a1;">Jarak: ${km} km dari Kamu</span>
          </div>`
        )
        .addTo(group);

      marker.on('click', () => {
        onSelectSupplier(supplier);
      });
    });

    if (nearBounds.length > 1) {
      map.fitBounds(nearBounds, { padding: [40, 40], maxZoom: 13 });
    } else {
      map.setView([userLocation.lat, userLocation.lng], 12);
    }
  }, [suppliers, userLocation, onSelectSupplier]);

  return (
    <div className={`relative ${heightClass} overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm`}>
      <div ref={mapContainerRef} className="z-0 h-full w-full" />
      <div className="pointer-events-none absolute left-3 top-3 z-[400] flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-700 shadow">
          <MapPin size={13} className="mr-1 inline text-air-600" />
          Kamu: {userLocation.lat.toFixed(4)}, {userLocation.lng.toFixed(4)}
        </span>
        <button
          type="button"
          onClick={onRequestLocation}
          className="pointer-events-auto rounded-lg bg-air-700 px-3 py-1.5 text-[11px] font-bold text-white shadow hover:bg-air-900"
        >
          Lokasi saya
        </button>
      </div>
    </div>
  );
}

function ExplorePage({
  suppliers,
  supplierNameMap,
  allProducts,
  products,
  query,
  setQuery,
  category,
  setCategory,
  viewMap,
  setViewMap,
  userLocation,
  onRequestLocation,
  onSupplier,
  onSelectProduct,
  onAdd,
}) {
  const variedProducts = useMemo(() => {
    if (!products.length) return [];

    const buckets = new Map();
    for (const item of products) {
      const key = (item.name || '').trim().toLowerCase();
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(item);
    }

    const queues = Array.from(buckets.values()).map((group) =>
      [...group].sort((a, b) => Number(a.supplierId) - Number(b.supplierId))
    );

    const result = [];
    let added = true;
    while (added) {
      added = false;
      for (const queue of queues) {
        if (queue.length) {
          result.push(queue.shift());
          added = true;
        }
      }
    }
    return result;
  }, [products]);

  return (
    <div className="mx-auto max-w-[1120px]">
      <div className="mb-6">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[.18em] text-air-600">Jelajahi sekitar</p>
        <h1 className="font-display text-2xl font-extrabold text-air-900">Cari kebutuhan air</h1>
        <p className="mt-1 text-sm text-slate-500">Diurutkan otomatis dari supplier terdekat di Sungailiat, Bangka.</p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-100 bg-white p-3 shadow-sm">
        <div className="flex min-w-[190px] flex-1 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
          <Search size={16} className="text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nama supplier atau produk" className="w-full bg-transparent text-xs outline-none" />
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
          <MapPin size={15} className="text-air-600" />Sungailiat, Bangka
        </div>
        <div className="flex rounded-xl bg-slate-100 p-1">
          <button type="button" onClick={() => setViewMap(false)} className={`rounded-lg px-3 py-2 text-[11px] font-bold ${!viewMap ? 'bg-white text-air-700 shadow-sm' : 'text-slate-500'}`}>Daftar</button>
          <button type="button" onClick={() => setViewMap(true)} className={`rounded-lg px-3 py-2 text-[11px] font-bold ${viewMap ? 'bg-white text-air-700 shadow-sm' : 'text-slate-500'}`}>Peta</button>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {SUPPLIER_CATEGORIES.map((item) => (
          <button type="button" key={item} onClick={() => setCategory(item)} className={`rounded-full border px-3.5 py-2 text-[11px] font-semibold ${category === item ? 'border-air-700 bg-air-700 text-white' : 'border-slate-200 bg-white text-slate-500 hover:border-air-200'}`}>
            <Filter size={12} className="mr-1.5 inline" />{item}
          </button>
        ))}
      </div>

      <div className={`grid gap-4 ${viewMap ? 'lg:grid-cols-[1fr_1.2fr]' : ''}`}>
        <div className="space-y-3">
          {suppliers.map((s) => (
            <SupplierCard
              key={s.id}
              supplier={s}
              services={getSupplierServices(s, allProducts)}
              distanceLabel={`${s._distance.toFixed(1)} km`}
              onClick={() => onSupplier(s)}
            />
          ))}
          {!suppliers.length && <EmptyState title="Supplier belum ditemukan" text="Coba ubah kata pencarian atau kategori." />}
        </div>
        {viewMap && (
          <LeafletExploreMap
            suppliers={suppliers}
            userLocation={userLocation}
            onRequestLocation={onRequestLocation}
            onSelectSupplier={onSupplier}
            heightClass="h-[420px]"
          />
        )}
      </div>

      <div className="mt-8">
        <SectionTitle eyebrow="Katalog lokal" title="Produk & layanan tersedia" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {variedProducts.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              supplierName={supplierNameMap.get(Number(p.supplierId))}
              onSelect={() => onSelectProduct(p)}
              onAdd={onAdd}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function ComparePage({ products, suppliers, onAdd }) {
  const groups = [...new Set(products.map((p) => p.name))];
  return (
    <div className="mx-auto max-w-[1120px]">
      <div className="mb-6">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[.18em] text-air-600">Belanja cerdas</p>
        <h1 className="font-display text-2xl font-extrabold text-air-900">Bandingkan harga</h1>
        <p className="mt-1 text-sm text-slate-500">Diurutkan otomatis dari harga paling murah ke termahal.</p>
      </div>
      {groups.map((name) => {
        const rows = products
          .filter((p) => p.name === name)
          .sort((a, b) => Number(a.price) - Number(b.price));
        const lowestPrice = Number(rows[0]?.price || 0);

        return (
          <section key={name} className="mb-5 overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-air-50 text-air-600"><Droplets size={18} /></span>
                <div>
                  <h2 className="text-sm font-bold text-slate-800">{name}</h2>
                  <p className="text-[10px] text-slate-400">Mulai dari {money(lowestPrice)} · {rows.length} supplier</p>
                </div>
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {rows.map((p) => {
                const supplier = suppliers.find((s) => s.id === p.supplierId);
                const diff = Number(p.price) - lowestPrice;
                const isCheapest = diff === 0;
                return (
                  <div
                    key={p.id}
                    className={`flex flex-wrap items-center gap-3 px-5 py-4 ${isCheapest ? 'bg-emerald-50/40' : ''}`}
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg text-[10px] font-bold text-white" style={{ background: supplier?.color }}>{supplier?.initials}</span>
                    <div className="min-w-[140px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-bold text-slate-700">{supplier?.name}</p>
                        {isCheapest ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-700">Termurah</span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold text-slate-500">+{money(diff)}</span>
                        )}
                      </div>
                      <p className="mt-1 text-[10px] text-slate-400">{p.size} · stok {p.stock}</p>
                    </div>
                    <div className="mr-2 text-right">
                      <p className={`font-display text-sm font-extrabold ${isCheapest ? 'text-emerald-700' : 'text-air-800'}`}>{money(p.price)}</p>
                      <p className="text-[10px] text-slate-400">/{p.unit}</p>
                    </div>
                    <button type="button" onClick={() => onAdd(p)} className="rounded-lg bg-air-50 px-3 py-2 text-[10px] font-bold text-air-700 hover:bg-air-100">Pilih</button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function OrdersPage({ orders, suppliers, user, onLogin }) {
  if (!user) return <div className="mx-auto max-w-3xl"><EmptyState title="Masuk untuk melihat pesanan" text="Riwayat transaksi dan status pesanan tampil di sini." action={<button type="button" onClick={onLogin} className="mt-4 rounded-lg bg-air-700 px-4 py-2.5 text-xs font-bold text-white">Masuk / Daftar</button>} /></div>;
  return (
    <div className="mx-auto max-w-[1000px]">
      <div className="mb-6">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[.18em] text-air-600">Aktivitas akun</p>
        <h1 className="font-display text-2xl font-extrabold text-air-900">Pesanan saya</h1>
        <p className="mt-1 text-sm text-slate-500">Lacak status dan riwayat pembelian kamu.</p>
      </div>
      {!orders.length ? <EmptyState title="Belum ada pesanan" text="Pesanan baru akan muncul setelah checkout." /> : (
        <div className="space-y-3">
          {orders.map((order) => {
            const supplier = suppliers.find((s) => s.id === order.supplierId);
            return (
              <div key={order.id} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{order.id} · {new Date(order.createdAt).toLocaleDateString('id-ID')}</p>
                    <h2 className="mt-1 text-sm font-bold text-slate-800">{supplier?.name || `Supplier #${order.supplierId}`}</h2>
                  </div>
                  <span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${order.status === 'Selesai' ? 'bg-emerald-50 text-emerald-700' : order.status === 'Dibatalkan' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'}`}>
                    <Activity size={12} className="mr-1 inline" />{order.status}
                  </span>
                </div>
                <div className="my-4 space-y-2 border-y border-slate-100 py-3">
                  {order.items.map((item, index) => (
                    <div key={`${item.productId}-${index}`} className="flex justify-between text-xs">
                      <span className="text-slate-500">{item.name} × {item.quantity}</span>
                      <span className="font-semibold text-slate-700">{money(item.price * item.quantity)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="rounded-md bg-air-50 px-2 py-1 font-semibold text-air-700">{order.method}</span>
                    <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-700">{order.paymentMethod || 'COD'} · {order.paymentStatus || 'Pending'}</span>
                    <span>{order.address || 'Ambil di toko'}</span>
                  </span>
                  <span className="text-sm font-extrabold text-air-800">{money(order.total)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SupplierDashboard({ summary, onCreateProduct, onStock, onPrice, onStatus }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: 'Air Minum Isi Ulang',
    variantName: '',
    volume: '19',
    unit: 'galon',
    price: '7000',
    stock: '20',
  });

  if (!summary) return <EmptyState title="Memuat dashboard" text="Memuat data toko supplier..." />;
  const revenue = summary.orders.reduce((sum, o) => sum + o.total, 0);

  async function handleAddProduct(event) {
    event.preventDefault();
    const ok = await onCreateProduct({
      name: form.name,
      category: form.category,
      variantName: form.variantName,
      volume: Number(form.volume),
      volumeUnit: 'liter',
      unit: form.unit,
      price: Number(form.price),
      stock: Number(form.stock),
    });
    if (ok) {
      setForm({
        name: '',
        category: 'Air Minum Isi Ulang',
        variantName: '',
        volume: '19',
        unit: 'galon',
        price: '7000',
        stock: '20',
      });
      setShowForm(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1120px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[.18em] text-air-600">Area mitra</p>
          <h1 className="font-display text-2xl font-extrabold text-air-900">Dashboard Supplier</h1>
          <p className="mt-1 text-sm text-slate-500">Kelola produk, stok, dan pesanan toko kamu.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-2 rounded-xl bg-air-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-air-900"
        >
          {showForm ? <X size={15} /> : <Plus size={15} />}
          {showForm ? 'Tutup form' : 'Tambah produk baru'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleAddProduct} className="mb-6 rounded-2xl border border-air-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-bold text-air-900">Tambah Produk Baru ke Katalog</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-600">
              Nama produk
              <input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-air-500" placeholder="Contoh: Air Galon Isi Ulang RO" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Kategori air
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-air-500">
                <option value="Air Minum Isi Ulang">Air Minum Isi Ulang</option>
                <option value="Air Minum Kemasan">Air Minum Kemasan</option>
                <option value="Air Bersih">Air Bersih</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Nama varian
              <input value={form.variantName} onChange={(e) => setForm({ ...form, variantName: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-air-500" placeholder="Contoh: Isi Ulang 19L / Tangki 5.000L" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Volume
              <input required type="number" step="0.1" min="0.1" value={form.volume} onChange={(e) => setForm({ ...form, volume: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-air-500" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Satuan jual
              <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-air-500">
                <option value="galon">galon</option>
                <option value="dus">dus</option>
                <option value="botol">botol</option>
                <option value="tangki">tangki</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-semibold text-slate-600">
                Harga
                <input required type="number" min="500" step="500" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-air-500" />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Stok awal
                <input required type="number" min="0" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-air-500" />
              </label>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-50">Batal</button>
            <button type="submit" className="rounded-xl bg-air-700 px-5 py-2 text-xs font-bold text-white hover:bg-air-900">Simpan produk</button>
          </div>
        </form>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Total produk', value: summary.products.length, icon: Package },
          { label: 'Pesanan masuk', value: summary.orders.length, icon: ClipboardList },
          { label: 'Total penjualan', value: money(revenue), icon: Activity },
          { label: 'Stok menipis', value: summary.products.filter((p) => p.stock < 10).length, icon: Clock3 },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
            <Icon size={17} className="mb-3 text-air-600" />
            <p className="font-display text-xl font-extrabold text-air-900">{value}</p>
            <p className="mt-1 text-[10px] text-slate-400">{label}</p>
          </div>
        ))}
      </div>

      <section className="mb-5 rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-slate-800">Produk, harga & stok</h2>
            <p className="mt-1 text-[10px] text-slate-400">Sesuaikan harga per Rp1.000 atau stok per unit.</p>
          </div>
          <Package size={18} className="text-air-600" />
        </div>
        {!summary.products.length ? (
          <p className="p-5 text-xs text-slate-400">Belum ada produk di toko kamu. Klik &quot;Tambah produk baru&quot; di kanan atas.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {summary.products.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-air-50 text-air-600"><Droplets size={17} /></span>
                <div className="min-w-[150px] flex-1">
                  <p className="text-xs font-bold text-slate-700">{p.name}</p>
                  <p className="mt-1 text-[10px] text-slate-400">{p.size} · {money(p.price)}</p>
                </div>
                <button type="button" onClick={() => onPrice(p.id, Math.max(1000, p.price - 1000))} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-[10px] font-bold text-slate-600 hover:border-air-300 hover:text-air-700">-Rp1rb</button>
                <button type="button" onClick={() => onPrice(p.id, p.price + 1000)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-[10px] font-bold text-slate-600 hover:border-air-300 hover:text-air-700">+Rp1rb</button>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${p.stock < 10 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>Stok {p.stock}</span>
                <button type="button" onClick={() => onStock(p.id, p.stock + 5)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-[10px] font-bold text-slate-600 hover:border-air-300 hover:text-air-700"><Plus size={13} />5</button>
                <button type="button" onClick={() => onStock(p.id, Math.max(0, p.stock - 1))} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:text-rose-600" aria-label="Kurangi stok"><Minus size={13} /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-sm font-bold text-slate-800">Pesanan toko</h2></div>
        {!summary.orders.length ? (
          <p className="p-5 text-xs text-slate-400">Belum ada pesanan.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {summary.orders.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-[150px] flex-1">
                  <p className="text-xs font-bold text-slate-700">{o.id}</p>
                  <p className="mt-1 text-[10px] text-slate-400">{o.customerName} · {o.method} · {o.paymentMethod || 'COD'} · {money(o.total)}</p>
                </div>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-700">{o.status}</span>
                <select value={o.status} onChange={(e) => onStatus(o.id, e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] font-semibold text-slate-600">
                  <option>Menunggu konfirmasi</option>
                  <option>Diproses</option>
                  <option>Siap diambil</option>
                  <option>Dalam pengantaran</option>
                  <option>Selesai</option>
                  <option>Dibatalkan</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AdminDashboard({ summary, onToggle }) {
  if (!summary) return <EmptyState title="Memuat dashboard" text="Memuat data administrasi..." />;
  return (
    <div className="mx-auto max-w-[1120px]">
      <div className="mb-6">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[.18em] text-air-600">Pengelolaan platform</p>
        <h1 className="font-display text-2xl font-extrabold text-air-900">Dashboard Admin</h1>
        <p className="mt-1 text-sm text-slate-500">Pantau akun, supplier, dan transaksi AIRIN.</p>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Total pengguna', value: summary.users.length, icon: Users },
          { label: 'Supplier terdaftar', value: summary.suppliers.length, icon: Store },
          { label: 'Total pesanan', value: summary.orders.length, icon: ClipboardList },
          { label: 'Supplier aktif', value: summary.suppliers.filter((s) => s.open).length, icon: Activity },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
            <Icon size={17} className="mb-3 text-air-600" />
            <p className="font-display text-2xl font-extrabold text-air-900">{value}</p>
            <p className="mt-1 text-[10px] text-slate-400">{label}</p>
          </div>
        ))}
      </div>
      <section className="mb-5 rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-800">Pengguna terdaftar</h2>
          <p className="mt-1 text-[10px] text-slate-400">Data langsung dari tabel users.</p>
        </div>
        <div className="divide-y divide-slate-100">
          {summary.users.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-5 py-3.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-air-50 text-xs font-bold text-air-700">{u.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-700">{u.name}</p>
                <p className="text-[10px] text-slate-400">{u.email}</p>
              </div>
              <span className="rounded-full bg-air-50 px-2.5 py-1 text-[10px] font-bold capitalize text-air-700">{u.role}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-sm font-bold text-slate-800">Supplier & status toko</h2></div>
        <div className="divide-y divide-slate-100">
          {summary.suppliers.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg text-[10px] font-bold text-white" style={{ background: s.color }}>{s.initials}</span>
              <div className="min-w-[150px] flex-1">
                <p className="text-xs font-bold text-slate-700">{s.name}</p>
                <p className="mt-1 text-[10px] text-slate-400">{s.category} · {s.address}</p>
              </div>
              <span className={`text-[10px] font-bold ${s.open ? 'text-emerald-600' : 'text-slate-400'}`}>{s.open ? 'Aktif' : 'Nonaktif'}</span>
              <button type="button" onClick={() => onToggle(s.id, !s.open)} className={`rounded-lg px-3 py-2 text-[10px] font-bold ${s.open ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}>{s.open ? 'Nonaktifkan' : 'Aktifkan'}</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function SupplierModal({ supplier, services = [], products, onClose, onAdd }) {
  const waterSources = getSupplierWaterSources(supplier, products);
  const reviewCount = Number(supplier.reviews || 0);
  const hasReviews = reviewCount > 0 && Number(supplier.rating) > 0;

  return (
    <Modal onClose={onClose}>
      <div className="border-b border-slate-100 px-6 py-5">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ background: supplier.color }}>{supplier.initials}</span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-air-900">{supplier.name}</h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {typeof supplier._distance === 'number' ? `${supplier._distance.toFixed(1)} km dari lokasi kamu` : 'Layanan lengkap kebutuhan air'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><MapPin size={14} className="text-air-600" />{supplier.address || 'Sungailiat, Kabupaten Bangka'}</p>
        <div className="mt-3 rounded-xl bg-air-50/70 px-3.5 py-2.5 text-[11px]">
          <span className="font-bold text-air-900">Sumber air: </span>
          <span className="text-slate-600">{waterSources.join(' · ')}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {services.map((svc) => (
            <span key={svc} className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
              {svc}
            </span>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {hasReviews ? (
            <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-600">
              <Star size={11} fill="currentColor" />{Number(supplier.rating).toFixed(1)}{' '}
              <span className="font-normal text-amber-700/80">({reviewCount} ulasan)</span>
            </span>
          ) : (
            <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
              <Star size={11} />Belum ada ulasan
            </span>
          )}
          {supplier.delivery && <span className="rounded-full bg-air-50 px-2.5 py-1 text-[10px] font-bold text-air-700"><Truck size={11} className="mr-1 inline" />Delivery</span>}
          {supplier.pickup && <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[10px] font-bold text-violet-700"><ShoppingBag size={11} className="mr-1 inline" />Pickup</span>}
        </div>
      </div>
      <div className="max-h-[55vh] space-y-3 overflow-y-auto p-5">
        {products.length ? products.map((p) => (
          <div key={p.id} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-air-50 text-air-600"><Droplets size={20} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-700">{p.name}</p>
              <p className="mt-0.5 text-[10px] text-slate-400">{p.size} · stok {p.stock}</p>
              <p className="mt-1 text-[10px] font-medium text-air-700">Sumber: {getProductWaterSource(p)}</p>
              <p className="mt-1 text-xs font-extrabold text-air-800">{money(p.price)}</p>
            </div>
            <button type="button" onClick={() => onAdd(p)} className="rounded-lg bg-air-700 p-2 text-white hover:bg-air-900"><Plus size={17} /></button>
          </div>
        )) : <p className="py-6 text-center text-xs text-slate-400">Belum ada produk terdaftar untuk supplier ini.</p>}
      </div>
    </Modal>
  );
}

function ProductModal({ product, supplier, onClose, onAdd }) {
  return (
    <Modal onClose={onClose}>
      <div className="p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-air-50 text-air-600"><Droplets size={24} /></span>
            <div>
              <span className="rounded-md bg-air-50 px-2 py-0.5 text-[10px] font-bold text-air-700">{product.category}</span>
              <h2 className="mt-1 font-display text-lg font-extrabold text-air-900">{product.name}</h2>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="mt-4 space-y-2.5 rounded-xl bg-slate-50 p-4 text-xs">
          <div className="flex justify-between gap-3">
            <span className="text-slate-400">Supplier</span>
            <span className="text-right font-bold text-slate-700">{supplier?.name || `Supplier #${product.supplierId}`}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-slate-400">Sumber air</span>
            <span className="text-right font-semibold text-air-800">{getProductWaterSource(product)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-slate-400">Ukuran / satuan</span>
            <span className="font-semibold text-slate-700">{product.size} · per {product.unit}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-slate-400">Ketersediaan stok</span>
            <span className="font-semibold text-slate-700">{product.stock} {product.unit}</span>
          </div>
          <div className="flex justify-between border-t border-slate-200/70 pt-2.5 text-sm">
            <span className="font-semibold text-slate-600">Harga</span>
            <span className="font-display font-extrabold text-air-800">{money(product.price)}</span>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-3 text-xs font-bold text-slate-600 hover:bg-slate-50">
            Tutup
          </button>
          <button
            type="button"
            disabled={product.stock < 1}
            onClick={() => { onAdd(product); onClose(); }}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-air-700 py-3 text-xs font-bold text-white hover:bg-air-900 disabled:opacity-40"
          >
            <Plus size={15} />Tambah ke keranjang
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CartDrawer({ cart, supplier, onClose, onQuantity, onCheckout }) {
  return (
    <div className="fixed inset-0 z-[600] flex justify-end bg-slate-900/30" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex h-full w-full max-w-[430px] flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-extrabold text-air-900">Keranjang</h2>
            <p className="text-[10px] text-slate-400">{supplier?.name || 'Belanja kamu'}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={19} /></button>
        </div>
        {!cart.length ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-air-50 text-air-600"><ShoppingCart size={27} /></span>
            <p className="font-bold text-slate-700">Keranjang masih kosong</p>
            <p className="mt-2 text-xs text-slate-400">Tambahkan produk buat mulai belanja.</p>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {cart.map((item) => (
                <div key={item.id} className="flex gap-3 rounded-xl border border-slate-100 p-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-air-50 text-air-600"><Droplets size={21} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-700">{item.name}</p>
                    <p className="mt-1 text-[10px] text-slate-400">{item.size}</p>
                    <p className="mt-2 text-xs font-extrabold text-air-700">{money(item.price)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => onQuantity(item.id, -1)} className="rounded-md border border-slate-200 p-1.5 text-slate-500"><Minus size={12} /></button>
                    <span className="min-w-6 text-center text-xs font-bold">{item.quantity}</span>
                    <button type="button" onClick={() => onQuantity(item.id, 1)} className="rounded-md border border-slate-200 p-1.5 text-slate-500"><Plus size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-100 p-5">
              <div className="mb-4 flex justify-between text-sm">
                <span className="text-slate-500">Subtotal</span>
                <span className="font-extrabold text-slate-800">{money(cart.reduce((sum, item) => sum + item.price * item.quantity, 0))}</span>
              </div>
              <button type="button" onClick={onCheckout} className="flex w-full items-center justify-center gap-2 rounded-xl bg-air-700 py-3 text-sm font-bold text-white hover:bg-air-900">Lanjut checkout <ArrowRight size={16} /></button>
              <p className="mt-3 text-center text-[10px] text-slate-400">Ongkir dihitung berdasarkan metode layanan.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function CheckoutModal({ cart, supplier, checkout, setCheckout, onClose, onSubmit }) {
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryFee = checkout.method === 'Delivery' ? 5000 : 0;
  return (
    <Modal onClose={onClose}>
      <form onSubmit={onSubmit} className="flex max-h-[90vh] flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-air-600">Langkah terakhir</p>
            <h2 className="mt-1 font-display text-lg font-extrabold text-air-900">Checkout</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="space-y-5 overflow-y-auto p-6">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-semibold text-slate-400">Supplier</p>
            <p className="mt-1 text-xs font-bold text-slate-700">{supplier?.name}</p>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold text-slate-700">Pilih metode pemenuhan</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setCheckout({ ...checkout, method: 'Delivery' })} className={`rounded-xl border p-3 text-left ${checkout.method === 'Delivery' ? 'border-air-500 bg-air-50' : 'border-slate-200'}`}>
                <Truck size={17} className="mb-2 text-air-600" />
                <span className="block text-xs font-bold">Delivery</span>
                <span className="text-[10px] text-slate-400">Antar ke alamat</span>
              </button>
              <button type="button" onClick={() => setCheckout({ ...checkout, method: 'Pickup' })} className={`rounded-xl border p-3 text-left ${checkout.method === 'Pickup' ? 'border-air-500 bg-air-50' : 'border-slate-200'}`}>
                <ShoppingBag size={17} className="mb-2 text-air-600" />
                <span className="block text-xs font-bold">Pickup</span>
                <span className="text-[10px] text-slate-400">Ambil di toko</span>
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold text-slate-700">Pilih metode pembayaran</p>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_OPTIONS.map(({ id, label, desc, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCheckout({ ...checkout, paymentMethod: id })}
                  className={`rounded-xl border p-3 text-left transition ${checkout.paymentMethod === id ? 'border-air-500 bg-air-50' : 'border-slate-200 hover:border-slate-300'}`}
                >
                  <Icon size={16} className="mb-2 text-air-600" />
                  <span className="block text-[11px] font-bold text-slate-800">{label}</span>
                  <span className="block text-[9px] text-slate-400">{desc}</span>
                </button>
              ))}
            </div>
          </div>

          {checkout.method === 'Delivery' && (
            <label className="block text-xs font-bold text-slate-700">
              Alamat pengantaran
              <textarea required minLength={8} value={checkout.address} onChange={(e) => setCheckout({ ...checkout, address: e.target.value })} rows={3} className="mt-2 w-full resize-none rounded-xl border border-slate-200 p-3 text-xs font-normal outline-none focus:border-air-500" placeholder="Masukkan alamat lengkap" />
            </label>
          )}

          <div className="space-y-2 border-t border-slate-100 pt-4 text-xs">
            <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            <div className="flex justify-between text-slate-500"><span>Ongkos kirim</span><span>{deliveryFee ? money(deliveryFee) : 'Gratis'}</span></div>
            <div className="flex justify-between text-slate-500"><span>Pembayaran</span><span className="font-semibold text-slate-700">{checkout.paymentMethod}</span></div>
            <div className="flex justify-between border-t border-slate-100 pt-3 text-sm font-extrabold text-air-900"><span>Total pembayaran</span><span>{money(subtotal + deliveryFee)}</span></div>
          </div>

          <button type="submit" className="w-full rounded-xl bg-air-700 py-3 text-sm font-bold text-white hover:bg-air-900">Buat pesanan</button>
        </div>
      </form>
    </Modal>
  );
}

function AuthModal({ mode, setMode, form, setForm, onClose, onSubmit }) {
  return (
    <Modal onClose={onClose}>
      <div className="max-h-[90vh] overflow-y-auto p-6 sm:p-7">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-air-50 text-air-700"><Droplets size={23} /></span>
            <h2 className="font-display text-xl font-extrabold text-air-900">{mode === 'login' ? 'Selamat datang kembali' : 'Buat akun AIRIN'}</h2>
            <p className="mt-1 text-xs text-slate-400">{mode === 'login' ? 'Masuk dengan akun terdaftar di database.' : 'Pilih jenis akun dan lengkapi data kamu.'}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setForm({ ...form, role: 'customer' })} className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${form.role !== 'supplier' ? 'border-air-600 bg-air-50 text-air-800' : 'border-slate-200 text-slate-500'}`}>Customer</button>
                <button type="button" onClick={() => setForm({ ...form, role: 'supplier' })} className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${form.role === 'supplier' ? 'border-air-600 bg-air-50 text-air-800' : 'border-slate-200 text-slate-500'}`}>Mitra Supplier</button>
              </div>

              <label className="block text-xs font-semibold text-slate-600">
                Nama lengkap
                <input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-air-500" placeholder="Nama kamu" />
              </label>

              {form.role === 'supplier' && (
                <>
                  <label className="block text-xs font-semibold text-slate-600">
                    Nama toko / usaha
                    <input required minLength={2} value={form.supplierName} onChange={(e) => setForm({ ...form, supplierName: e.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-air-500" placeholder="Contoh: Depot Tirta Jaya" />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Kategori usaha
                    <select value={form.supplierType} onChange={(e) => setForm({ ...form, supplierType: e.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-air-500">
                      <option value="Campuran">Campuran</option>
                      <option value="Depot Air">Depot Air</option>
                      <option value="Toko Air Kemasan">Toko Air Kemasan</option>
                      <option value="Penyedia Air Bersih">Penyedia Air Bersih</option>
                      <option value="Penyedia Air Tangki">Penyedia Air Tangki</option>
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Alamat toko
                    <input required minLength={5} value={form.supplierAddress} onChange={(e) => setForm({ ...form, supplierAddress: e.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-air-500" placeholder="Jl. Sudirman No. 10, Sungailiat" />
                  </label>
                </>
              )}
            </>
          )}

          <label className="block text-xs font-semibold text-slate-600">
            Email
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-air-500" placeholder="nama@email.com" />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Kata sandi
            <input required type="password" minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-air-500" placeholder="Minimal 6 karakter" />
          </label>

          <button type="submit" className="w-full rounded-xl bg-air-700 py-3 text-sm font-bold text-white hover:bg-air-900">
            {mode === 'login' ? 'Masuk' : form.role === 'supplier' ? 'Daftar sebagai Supplier' : 'Daftar sebagai Customer'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-500">
          {mode === 'login' ? 'Belum punya akun?' : 'Sudah punya akun?'}{' '}
          <button type="button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')} className="font-bold text-air-700">
            {mode === 'login' ? 'Daftar' : 'Masuk'}
          </button>
        </p>
      </div>
    </Modal>
  );
}

function Modal({ children, onClose }) {
  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center bg-slate-900/35 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[90vh] w-full max-w-[480px] overflow-hidden rounded-2xl bg-white shadow-2xl">{children}</div>
    </div>
  );
}

function EmptyState({ title, text, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
      <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-air-50 text-air-600"><Droplets size={22} /></span>
      <p className="font-display text-base font-extrabold text-air-900">{title}</p>
      <p className="mt-2 text-xs text-slate-400">{text}</p>
      {action}
    </div>
  );
}

export default App;