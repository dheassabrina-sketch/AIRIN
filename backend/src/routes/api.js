import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getPool } from '../config/database.js';
import { createToken, requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

const ALLOWED_PAYMENT_METHODS = ['COD', 'Bank Transfer', 'E-Wallet'];

const DB_TO_UI_STATUS = {
  Pending: 'Menunggu konfirmasi',
  Confirmed: 'Diproses',
  Processing: 'Diproses',
  'On Delivery': 'Dalam pengantaran',
  Completed: 'Selesai',
  Cancelled: 'Dibatalkan',
};

const UI_TO_DB_STATUS = {
  'Menunggu konfirmasi': 'Pending',
  Diproses: 'Processing',
  'Siap diambil': 'Confirmed',
  'Dalam pengantaran': 'On Delivery',
  Selesai: 'Completed',
  Dibatalkan: 'Cancelled',
};

const publicUser = ({ id, name, email, role, supplierId, active = true }) => ({
  id,
  name,
  email,
  role,
  supplierId: supplierId || null,
  active: active !== false,
});

const mapDbUser = (row) => ({
  id: row.user_id,
  name: row.full_name,
  phone: row.phone_number || '',
  email: row.email,
  role: row.role || 'customer',
  supplierId: row.supplier_id || null,
  active: true,
});

const mapDbSupplier = (supplier) => ({
  id: supplier.supplier_id,
  name: supplier.supplier_name,
  category: supplier.supplier_type,
  address: supplier.address,
  lat: supplier.latitude,
  lng: supplier.longitude,
  delivery: Boolean(supplier.supports_delivery),
  pickup: Boolean(supplier.supports_pickup),
  open: Boolean(supplier.is_accepting_orders),
  initials: String(supplier.supplier_name || 'AR')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase(),
  color: '#5B8FB9',
});

const mapDbProduct = (row) => {
  const volumeText = row.volume
    ? `${Number(row.volume)} ${row.volume_unit || 'liter'}`
    : row.sales_unit || 'unit';

  return {
    id: row.variant_id,
    productId: row.product_id,
    supplierId: row.supplier_id,
    supplier: row.supplier_name || '',
    name: row.product_name || row.variant_name,
    variantName: row.variant_name,
    category: row.water_category || row.variant_name || 'Air Minum',
    size: volumeText,
    unit: row.sales_unit || 'galon',
    price: Number(row.price),
    stock: Number(row.stock),
    minOrder: Number(row.min_order_quantity || 1),
    available: Boolean(row.is_available),
  };
};

// Helper mengambil pesanan lengkap dengan rincian produk & info pembayaran
async function fetchOrdersFromDb(whereClause = '', params = []) {
  const [orderRows] = await getPool().query(
    `SELECT
      o.order_id,
      o.user_id,
      o.supplier_id,
      o.order_date,
      o.recipient_name,
      o.delivery_address,
      o.purchase_method,
      o.product_total,
      o.delivery_fee,
      o.grand_total,
      o.order_status,
      p.payment_method,
      p.payment_status,
      p.payment_reference
    FROM orders o
    LEFT JOIN payments p ON p.order_id = o.order_id
    ${whereClause}
    ORDER BY o.order_date DESC, o.order_id DESC`,
    params,
  );

  if (orderRows.length === 0) return [];

  const orderIds = orderRows.map((row) => row.order_id);
  const [detailRows] = await getPool().query(
    `SELECT
      order_id,
      variant_id,
      product_name_snapshot,
      unit_price,
      quantity
    FROM order_details
    WHERE order_id IN (?)`,
    [orderIds],
  );

  const detailsByOrder = new Map();
  for (const detail of detailRows) {
    const list = detailsByOrder.get(detail.order_id) || [];
    list.push({
      productId: detail.variant_id,
      name: detail.product_name_snapshot,
      quantity: Number(detail.quantity),
      price: Number(detail.unit_price),
    });
    detailsByOrder.set(detail.order_id, list);
  }

  return orderRows.map((row) => ({
    id: `AIR-${String(row.order_id).padStart(4, '0')}`,
    orderId: row.order_id,
    customerId: row.user_id,
    customerName: row.recipient_name,
    supplierId: row.supplier_id,
    items: detailsByOrder.get(row.order_id) || [],
    subtotal: Number(row.product_total),
    deliveryFee: Number(row.delivery_fee),
    total: Number(row.grand_total),
    method: row.purchase_method,
    paymentMethod: row.payment_method || 'COD',
    paymentStatus: row.payment_status || 'Pending',
    paymentReference: row.payment_reference || null,
    status: DB_TO_UI_STATUS[row.order_status] || row.order_status,
    address: row.delivery_address,
    createdAt: row.order_date,
  }));
}

// ================= HEALTH =================

router.get('/health', (_request, response) => {
  response.json({ status: 'ok', service: 'airin-api', mode: 'mysql' });
});

router.get('/health/db', async (_request, response) => {
  try {
    await getPool().query('SELECT 1');
    response.json({
      status: 'ok',
      database: process.env.DB_NAME || 'airin_db_v21',
    });
  } catch (error) {
    console.error('MySQL health check failed:', error.message);
    response.status(503).json({
      status: 'unavailable',
      database: process.env.DB_NAME || 'airin_db_v21',
      message: 'Koneksi MySQL gagal. Periksa service, database, dan kredensial pada backend/.env.',
    });
  }
});

// ================= AUTH =================

router.post('/auth/login', async (request, response) => {
  try {
    const { email, password } = request.body || {};

    if (typeof email !== 'string' || typeof password !== 'string') {
      return response.status(400).json({
        message: 'Email dan kata sandi wajib diisi.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [rows] = await getPool().query(
      `SELECT u.user_id, u.full_name, u.phone_number, u.email, u.password_hash, u.role, ws.supplier_id
       FROM users u
       LEFT JOIN water_suppliers ws ON ws.user_id = u.user_id
       WHERE LOWER(u.email) = ?
       LIMIT 1`,
      [normalizedEmail],
    );

    const dbUser = rows[0];
    if (!dbUser) {
      return response.status(401).json({
        message: 'Email atau kata sandi tidak cocok.',
      });
    }

    const isBcryptHash =
      typeof dbUser.password_hash === 'string' &&
      dbUser.password_hash.startsWith('$2');
    const passwordValid = isBcryptHash
      ? await bcrypt.compare(password, dbUser.password_hash)
      : password === dbUser.password_hash;

    if (!passwordValid) {
      return response.status(401).json({
        message: 'Email atau kata sandi tidak cocok.',
      });
    }

    await getPool().query(
      'UPDATE users SET updated_at = NOW() WHERE user_id = ?',
      [dbUser.user_id],
    );

    const user = mapDbUser(dbUser);

    return response.json({
      token: createToken(user),
      user: publicUser(user),
      demo: false,
    });
  } catch (error) {
    console.error('Login failed:', error.message);
    return response.status(500).json({
      message: 'Gagal memproses login ke database.',
    });
  }
});

router.post('/auth/register', async (request, response) => {
  const connection = await getPool().getConnection();
  try {
    const {
      name,
      email,
      password,
      phone = '',
      role = 'customer',
      supplierName = '',
      supplierType = 'Depot Air',
      supplierAddress = '',
    } = request.body || {};

    const selectedRole = role === 'supplier' ? 'supplier' : 'customer';

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      return response.status(400).json({
        message: 'Isi nama, email valid, dan kata sandi minimal 6 karakter.',
      });
    }

    if (selectedRole === 'supplier' && (!supplierName.trim() || !supplierAddress.trim())) {
      return response.status(400).json({
        message: 'Nama toko dan alamat toko wajib diisi untuk pendaftaran Supplier.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = String(phone || '').trim() || null;

    const [existing] = await connection.query(
      'SELECT user_id FROM users WHERE LOWER(email) = ? LIMIT 1',
      [normalizedEmail],
    );

    if (existing.length > 0) {
      return response.status(409).json({
        message: 'Email sudah terdaftar.',
      });
    }

    await connection.beginTransaction();

    const passwordHash = await bcrypt.hash(password, 10);
    const [result] = await connection.query(
      `INSERT INTO users (full_name, phone_number, email, password_hash, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
      [name.trim(), normalizedPhone, normalizedEmail, passwordHash, selectedRole],
    );

    const newUserId = result.insertId;
    let newSupplierId = null;

    if (selectedRole === 'supplier') {
      const [supplierResult] = await connection.query(
        `INSERT INTO water_suppliers (
          user_id, supplier_name, supplier_type, address,
          supports_delivery, supports_pickup, is_accepting_orders, is_active
        ) VALUES (?, ?, ?, ?, 1, 1, 1, 1)`,
        [
          newUserId,
          supplierName.trim(),
          supplierType || 'Depot Air',
          supplierAddress.trim(),
        ],
      );
      newSupplierId = supplierResult.insertId;
    }

    await connection.commit();

    const user = {
      id: newUserId,
      name: name.trim(),
      email: normalizedEmail,
      role: selectedRole,
      supplierId: newSupplierId,
      active: true,
    };

    return response.status(201).json({
      token: createToken(user),
      user: publicUser(user),
      demo: false,
    });
  } catch (error) {
    await connection.rollback();
    console.error('Register failed:', error.message);
    return response.status(500).json({
      message: `Gagal mendaftarkan akun ke database: ${error.message}`,
    });
  } finally {
    connection.release();
  }
});

router.get('/auth/me', requireAuth, async (request, response) => {
  try {
    const [rows] = await getPool().query(
      `SELECT u.user_id, u.full_name, u.phone_number, u.email, u.role, ws.supplier_id
       FROM users u
       LEFT JOIN water_suppliers ws ON ws.user_id = u.user_id
       WHERE u.user_id = ?
       LIMIT 1`,
      [Number(request.auth.sub)],
    );

    const dbUser = rows[0];
    if (!dbUser) {
      return response.status(401).json({
        message: 'Akun tidak ditemukan.',
      });
    }

    return response.json({
      user: publicUser(mapDbUser(dbUser)),
      demo: false,
    });
  } catch (error) {
    console.error('Fetch current user failed:', error.message);
    return response.status(500).json({
      message: 'Gagal mengambil data akun.',
    });
  }
});

// ================= SUPPLIERS & PRODUCTS =================

router.get('/suppliers', async (request, response) => {
  try {
    const { q = '', category = '' } = request.query;
    const search = String(q).trim();
    const selectedCategory = String(category).trim();

    const [rows] = await getPool().query(
      `SELECT
        supplier_id, supplier_name, supplier_type, address,
        latitude, longitude, supports_delivery, supports_pickup,
        is_accepting_orders, is_active
      FROM water_suppliers
      WHERE is_active = 1
        AND (? = '' OR supplier_name LIKE ? OR supplier_type LIKE ? OR address LIKE ?)
        AND (? = '' OR ? = 'Semua' OR supplier_type = ?)
      ORDER BY supplier_name`,
      [
        search,
        `%${search}%`,
        `%${search}%`,
        `%${search}%`,
        selectedCategory,
        selectedCategory,
        selectedCategory,
      ],
    );

    return response.json({ items: rows.map(mapDbSupplier), demo: false });
  } catch (error) {
    console.error('Supplier query failed:', error.message);
    return response.status(500).json({
      message: 'Gagal mengambil data supplier dari database.',
    });
  }
});

router.get('/suppliers/:id', async (request, response) => {
  try {
    const supplierId = Number(request.params.id);
    const [supplierRows] = await getPool().query(
      `SELECT
        supplier_id, supplier_name, supplier_type, address,
        latitude, longitude, supports_delivery, supports_pickup,
        is_accepting_orders, is_active
      FROM water_suppliers
      WHERE supplier_id = ?
      LIMIT 1`,
      [supplierId],
    );

    if (!supplierRows[0]) {
      return response.status(404).json({ message: 'Supplier tidak ditemukan.' });
    }

    const [productRows] = await getPool().query(
      `SELECT pv.*, wp.product_name, wp.water_category, ws.supplier_name
       FROM product_variants pv
       LEFT JOIN water_products wp ON wp.product_id = pv.product_id
       LEFT JOIN water_suppliers ws ON ws.supplier_id = pv.supplier_id
       WHERE pv.supplier_id = ? AND pv.is_available = 1
       ORDER BY pv.price ASC`,
      [supplierId],
    );

    return response.json({
      item: mapDbSupplier(supplierRows[0]),
      products: productRows.map(mapDbProduct),
      demo: false,
    });
  } catch (error) {
    console.error('Supplier detail query failed:', error.message);
    return response.status(500).json({
      message: 'Gagal mengambil detail supplier dari database.',
    });
  }
});

router.get('/products', async (request, response) => {
  try {
    const { supplierId, q = '' } = request.query;
    const search = String(q).trim();

    const [rows] = await getPool().query(
      `SELECT pv.*, wp.product_name, wp.water_category, ws.supplier_name
       FROM product_variants pv
       LEFT JOIN water_products wp ON wp.product_id = pv.product_id
       LEFT JOIN water_suppliers ws ON ws.supplier_id = pv.supplier_id
       WHERE pv.is_available = 1
         AND (? IS NULL OR pv.supplier_id = ?)
         AND (? = '' OR pv.variant_name LIKE ? OR wp.product_name LIKE ? OR wp.water_category LIKE ? OR ws.supplier_name LIKE ?)
       ORDER BY pv.variant_id ASC`,
      [
        supplierId ? Number(supplierId) : null,
        supplierId ? Number(supplierId) : null,
        search,
        `%${search}%`,
        `%${search}%`,
        `%${search}%`,
        `%${search}%`,
      ],
    );

    return response.json({ items: rows.map(mapDbProduct), demo: false });
  } catch (error) {
    console.error('Products query failed:', error.message);
    return response.status(500).json({
      message: 'Gagal mengambil katalog produk dari database.',
    });
  }
});

router.post(
  '/products',
  requireAuth,
  requireRole('supplier', 'admin'),
  async (request, response) => {
    const connection = await getPool().getConnection();
    try {
      const supplierId =
        request.auth.role === 'supplier'
          ? Number(request.auth.supplierId)
          : Number(request.body?.supplierId);

      const {
        name = '',
        category = 'Air Minum Isi Ulang',
        variantName = '',
        volume = 19,
        volumeUnit = 'liter',
        unit = 'galon',
        price,
        stock,
        description = '',
      } = request.body || {};

      const numericPrice = Number(price);
      const numericStock = Number(stock);
      const numericVolume = Number(volume);

      if (
        !supplierId ||
        !String(name).trim() ||
        !Number.isFinite(numericPrice) ||
        numericPrice < 1 ||
        !Number.isInteger(numericStock) ||
        numericStock < 0 ||
        !Number.isFinite(numericVolume) ||
        numericVolume <= 0
      ) {
        return response.status(400).json({
          message: 'Lengkapi nama produk, volume, harga (>0), dan stok (>=0) dengan benar.',
        });
      }

      const cleanName = String(name).trim();
      const cleanVariant = String(variantName).trim() || `${numericVolume} ${volumeUnit}`;

      await connection.beginTransaction();

      // 1. Simpan induk produk ke tabel water_products
      const [productResult] = await connection.query(
        `INSERT INTO water_products (
          supplier_id, product_name, water_category, product_description, is_available
        ) VALUES (?, ?, ?, ?, 1)`,
        [
          supplierId,
          cleanName,
          category,
          String(description || '').trim() || `${cleanName} (${cleanVariant})`,
        ],
      );

      const newProductId = productResult.insertId;

      // 2. Simpan varian harga & stok ke tabel product_variants
      const [variantResult] = await connection.query(
        `INSERT INTO product_variants (
          product_id, supplier_id, variant_name, volume, volume_unit,
          sales_unit, price, stock, min_order_quantity, is_available
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        [
          newProductId,
          supplierId,
          cleanVariant,
          numericVolume,
          volumeUnit,
          unit,
          numericPrice,
          numericStock,
        ],
      );

      await connection.commit();

      return response.status(201).json({
        item: {
          id: variantResult.insertId,
          productId: newProductId,
          supplierId,
          name: cleanName,
          variantName: cleanVariant,
          category,
          size: `${numericVolume} ${volumeUnit}`,
          unit,
          price: numericPrice,
          stock: numericStock,
        },
        demo: false,
      });
    } catch (error) {
      await connection.rollback();
      console.error('Create product failed:', error.message);
      return response.status(500).json({
        message: `Gagal menambahkan produk ke database: ${error.message}`,
      });
    } finally {
      connection.release();
    }
  },
);

router.patch(
  '/products/:id/stock',
  requireAuth,
  requireRole('supplier', 'admin'),
  async (request, response) => {
    try {
      const variantId = Number(request.params.id);
      const stock = Number(request.body?.stock);

      if (!Number.isInteger(stock) || stock < 0) {
        return response.status(400).json({
          message: 'Stok harus berupa bilangan bulat positif.',
        });
      }

      const [result] = await getPool().query(
        'UPDATE product_variants SET stock = ?, updated_at = NOW() WHERE variant_id = ?',
        [stock, variantId],
      );

      if (result.affectedRows === 0) {
        return response.status(404).json({ message: 'Produk tidak ditemukan.' });
      }

      return response.json({ item: { id: variantId, stock }, demo: false });
    } catch (error) {
      console.error('Update stock failed:', error.message);
      return response.status(500).json({ message: 'Gagal memperbarui stok.' });
    }
  },
);

router.patch(
  '/products/:id/price',
  requireAuth,
  requireRole('supplier', 'admin'),
  async (request, response) => {
    try {
      const variantId = Number(request.params.id);
      const price = Number(request.body?.price);

      if (!Number.isInteger(price) || price < 1) {
        return response.status(400).json({
          message: 'Harga harus berupa angka positif.',
        });
      }

      const [result] = await getPool().query(
        'UPDATE product_variants SET price = ?, updated_at = NOW() WHERE variant_id = ?',
        [price, variantId],
      );

      if (result.affectedRows === 0) {
        return response.status(404).json({ message: 'Produk tidak ditemukan.' });
      }

      return response.json({ item: { id: variantId, price }, demo: false });
    } catch (error) {
      console.error('Update price failed:', error.message);
      return response.status(500).json({ message: 'Gagal memperbarui harga.' });
    }
  },
);

// ================= ORDERS, PAYMENTS & HISTORY =================

router.get('/orders', requireAuth, async (request, response) => {
  try {
    let whereClause = '';
    const params = [];

    if (request.auth.role === 'supplier') {
      whereClause = 'WHERE o.supplier_id = ?';
      params.push(Number(request.auth.supplierId));
    } else if (request.auth.role !== 'admin') {
      whereClause = 'WHERE o.user_id = ?';
      params.push(Number(request.auth.sub));
    }

    const items = await fetchOrdersFromDb(whereClause, params);
    return response.json({ items, demo: false });
  } catch (error) {
    console.error('Fetch orders failed:', error.message);
    return response.status(500).json({
      message: 'Gagal mengambil data pesanan dari database.',
    });
  }
});

router.post(
  '/orders',
  requireAuth,
  requireRole('customer'),
  async (request, response) => {
    const connection = await getPool().getConnection();
    try {
      const {
        supplierId,
        items,
        method,
        address = '',
        paymentMethod = 'COD',
        notes = null,
      } = request.body || {};

      const selectedPaymentMethod = ALLOWED_PAYMENT_METHODS.includes(paymentMethod)
        ? paymentMethod
        : 'COD';

      if (
        !supplierId ||
        !Array.isArray(items) ||
        items.length === 0 ||
        !['Delivery', 'Pickup'].includes(method)
      ) {
        return response.status(400).json({
          message: 'Informasi checkout tidak lengkap.',
        });
      }

      if (method === 'Delivery' && !address.trim()) {
        return response.status(400).json({
          message: 'Alamat pengantaran wajib diisi untuk metode Delivery.',
        });
      }

      const [supplierRows] = await connection.query(
        'SELECT supplier_id, supports_delivery, supports_pickup FROM water_suppliers WHERE supplier_id = ? LIMIT 1',
        [Number(supplierId)],
      );
      const dbSupplier = supplierRows[0];
      if (!dbSupplier) {
        return response.status(404).json({
          message: 'Supplier tidak ditemukan di database.',
        });
      }

      const [userRows] = await connection.query(
        'SELECT user_id, full_name, phone_number FROM users WHERE user_id = ? LIMIT 1',
        [Number(request.auth.sub)],
      );
      const dbUser = userRows[0];
      if (!dbUser) {
        return response.status(401).json({
          message: 'Akun pemesan tidak ditemukan di database.',
        });
      }

      const normalizedItems = [];
      for (const requested of items) {
        const quantity = Number(requested.quantity);
        if (!Number.isInteger(quantity) || quantity < 1) {
          return response.status(400).json({ message: 'Jumlah pesanan tidak valid.' });
        }

        const [variantRows] = await connection.query(
          `SELECT pv.*, wp.product_name
           FROM product_variants pv
           LEFT JOIN water_products wp ON wp.product_id = pv.product_id
           WHERE pv.variant_id = ? AND pv.supplier_id = ?
           LIMIT 1`,
          [Number(requested.productId), dbSupplier.supplier_id],
        );

        const variant = variantRows[0];
        if (!variant || quantity > Number(variant.stock)) {
          return response.status(400).json({
            message: 'Produk tidak tersedia di database atau jumlah melebihi stok.',
          });
        }

        const unitPrice = Number(variant.price);
        normalizedItems.push({
          variantId: variant.variant_id,
          name: variant.product_name || variant.variant_name,
          variantName: variant.variant_name,
          volume: Number(variant.volume || 19),
          volumeUnit: variant.volume_unit || 'liter',
          salesUnit: variant.sales_unit || 'galon',
          price: unitPrice,
          quantity,
          subtotal: unitPrice * quantity,
        });
      }

      const subtotal = normalizedItems.reduce((sum, item) => sum + item.subtotal, 0);
      const deliveryFee = method === 'Delivery' ? 5000 : 0;
      const grandTotal = subtotal + deliveryFee;
      const deliveryAddress =
        method === 'Delivery'
          ? address.trim()
          : 'Ambil di lokasi supplier (Pickup)';

      await connection.beginTransaction();

      // 1. Simpan alamat ke user_addresses jika Delivery
      let savedAddressId = null;
      if (method === 'Delivery') {
        const [addrResult] = await connection.query(
          `INSERT INTO user_addresses (
            user_id, label, recipient_name, recipient_phone, full_address, is_default
          ) VALUES (?, 'Pengiriman', ?, ?, ?, 0)`,
          [
            dbUser.user_id,
            dbUser.full_name,
            dbUser.phone_number || '-',
            deliveryAddress,
          ],
        );
        savedAddressId = addrResult.insertId;
      }

      // 2. Simpan header pesanan ke tabel orders
      const [orderResult] = await connection.query(
        `INSERT INTO orders (
          user_id, supplier_id, address_id, recipient_name, recipient_phone,
          delivery_address, purchase_method, product_total,
          delivery_fee, discount_amount, grand_total, order_status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Pending', ?)`,
        [
          dbUser.user_id,
          dbSupplier.supplier_id,
          savedAddressId,
          dbUser.full_name,
          dbUser.phone_number || '-',
          deliveryAddress,
          method,
          subtotal,
          deliveryFee,
          grandTotal,
          notes,
        ],
      );

      const newOrderId = orderResult.insertId;

      // 3. Simpan rincian item ke order_details & kurangi stok product_variants
      for (const item of normalizedItems) {
        await connection.query(
          `INSERT INTO order_details (
            order_id, variant_id, supplier_id,
            product_name_snapshot, variant_name_snapshot,
            volume_snapshot, volume_unit_snapshot, sales_unit_snapshot,
            unit_price, quantity, subtotal
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newOrderId,
            item.variantId,
            dbSupplier.supplier_id,
            item.name,
            item.variantName,
            item.volume,
            item.volumeUnit,
            item.salesUnit,
            item.price,
            item.quantity,
            item.subtotal,
          ],
        );

        await connection.query(
          'UPDATE product_variants SET stock = stock - ?, updated_at = NOW() WHERE variant_id = ?',
          [item.quantity, item.variantId],
        );
      }

      // 4. Catat pembayaran ke tabel payments
      const paymentRef = `PAY-AIR-${String(newOrderId).padStart(4, '0')}`;
      await connection.query(
        `INSERT INTO payments (
          order_id, payment_method, payment_amount, payment_status, payment_reference
        ) VALUES (?, ?, ?, 'Pending', ?)`,
        [newOrderId, selectedPaymentMethod, grandTotal, paymentRef],
      );

      // 5. Catat riwayat awal ke order_status_history
      await connection.query(
        `INSERT INTO order_status_history (order_id, status, status_note, changed_by)
         VALUES (?, 'Pending', ?, ?)`,
        [
          newOrderId,
          `Pesanan dibuat (${method} · ${selectedPaymentMethod})`,
          dbUser.user_id,
        ],
      );

      await connection.commit();

      return response.status(201).json({
        item: {
          id: `AIR-${String(newOrderId).padStart(4, '0')}`,
          orderId: newOrderId,
          customerId: dbUser.user_id,
          customerName: dbUser.full_name,
          supplierId: dbSupplier.supplier_id,
          items: normalizedItems.map((item) => ({
            productId: item.variantId,
            name: item.name,
            quantity: item.quantity,
            price: item.price,
          })),
          subtotal,
          deliveryFee,
          total: grandTotal,
          method,
          paymentMethod: selectedPaymentMethod,
          paymentStatus: 'Pending',
          paymentReference: paymentRef,
          status: 'Menunggu konfirmasi',
          address: deliveryAddress,
          createdAt: new Date().toISOString(),
        },
        demo: false,
      });
    } catch (error) {
      await connection.rollback();
      console.error('Create order failed:', error.message);
      return response.status(500).json({
        message: `Gagal menyimpan pesanan ke database: ${error.message}`,
      });
    } finally {
      connection.release();
    }
  },
);

router.patch(
  '/orders/:id/status',
  requireAuth,
  requireRole('supplier', 'admin'),
  async (request, response) => {
    const connection = await getPool().getConnection();
    try {
      const numericId = Number(String(request.params.id).replace(/\D/g, ''));
      const dbStatus = UI_TO_DB_STATUS[request.body?.status];

      if (!numericId || !dbStatus) {
        return response.status(400).json({
          message: 'ID atau status pesanan tidak valid.',
        });
      }

      await connection.beginTransaction();

      const [result] = await connection.query(
        'UPDATE orders SET order_status = ? WHERE order_id = ?',
        [dbStatus, numericId],
      );

      if (result.affectedRows === 0) {
        await connection.rollback();
        return response.status(404).json({ message: 'Pesanan tidak ditemukan.' });
      }

      await connection.query(
        `INSERT INTO order_status_history (order_id, status, status_note, changed_by)
         VALUES (?, ?, ?, ?)`,
        [
          numericId,
          dbStatus,
          `Status diubah menjadi ${request.body.status}`,
          Number(request.auth.sub),
        ],
      );

      if (dbStatus === 'Completed') {
        await connection.query(
          "UPDATE payments SET payment_status = 'Paid', paid_at = NOW() WHERE order_id = ?",
          [numericId],
        );
      }

      await connection.commit();

      return response.json({
        item: { id: request.params.id, status: request.body.status },
        demo: false,
      });
    } catch (error) {
      await connection.rollback();
      console.error('Update order status failed:', error.message);
      return response.status(500).json({
        message: 'Gagal memperbarui status pesanan.',
      });
    } finally {
      connection.release();
    }
  },
);

// ================= DASHBOARD SUPPLIER & ADMIN =================

router.get(
  '/supplier/summary',
  requireAuth,
  requireRole('supplier'),
  async (request, response) => {
    try {
      const supplierId = Number(request.auth.supplierId);
      const [productRows] = await getPool().query(
        `SELECT pv.*, wp.product_name, wp.water_category, ws.supplier_name
         FROM product_variants pv
         LEFT JOIN water_products wp ON wp.product_id = pv.product_id
         LEFT JOIN water_suppliers ws ON ws.supplier_id = pv.supplier_id
         WHERE pv.supplier_id = ?`,
        [supplierId],
      );
      const supplierOrders = await fetchOrdersFromDb(
        'WHERE o.supplier_id = ?',
        [supplierId],
      );

      return response.json({
        products: productRows.map(mapDbProduct),
        orders: supplierOrders,
        demo: false,
      });
    } catch (error) {
      console.error('Supplier summary failed:', error.message);
      return response.status(500).json({
        message: 'Gagal mengambil ringkasan supplier.',
      });
    }
  },
);

router.get(
  '/admin/summary',
  requireAuth,
  requireRole('admin'),
  async (_request, response) => {
    try {
      const [userRows] = await getPool().query(
        'SELECT user_id, full_name, phone_number, email, role FROM users ORDER BY user_id DESC',
      );
      const [supplierRows] = await getPool().query(
        `SELECT supplier_id, supplier_name, supplier_type, address,
                latitude, longitude, supports_delivery, supports_pickup,
                is_accepting_orders, is_active
         FROM water_suppliers ORDER BY supplier_name`,
      );
      const allOrders = await fetchOrdersFromDb();

      return response.json({
        users: userRows.map((row) => publicUser(mapDbUser(row))),
        suppliers: supplierRows.map(mapDbSupplier),
        orders: allOrders,
        demo: false,
      });
    } catch (error) {
      console.error('Admin summary failed:', error.message);
      return response.status(500).json({
        message: 'Gagal mengambil ringkasan admin.',
      });
    }
  },
);

router.patch(
  '/admin/suppliers/:id',
  requireAuth,
  requireRole('admin'),
  async (request, response) => {
    try {
      const supplierId = Number(request.params.id);
      if (typeof request.body?.open !== 'boolean') {
        return response.status(400).json({ message: 'Status supplier tidak valid.' });
      }

      const [result] = await getPool().query(
        'UPDATE water_suppliers SET is_accepting_orders = ? WHERE supplier_id = ?',
        [request.body.open ? 1 : 0, supplierId],
      );

      if (result.affectedRows === 0) {
        return response.status(404).json({ message: 'Supplier tidak ditemukan.' });
      }

      return response.json({
        item: { id: supplierId, open: request.body.open },
        demo: false,
      });
    } catch (error) {
      console.error('Update supplier status failed:', error.message);
      return response.status(500).json({
        message: 'Gagal memperbarui status supplier.',
      });
    }
  },
);

export default router;