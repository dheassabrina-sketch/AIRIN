import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getPool } from '../config/database.js';
import { createToken, requireAuth, requireRole } from '../middleware/auth.js';
import { demoUsers, orders, products, suppliers } from '../data/demoData.js';

const router = Router();
let nextUserId = 4;
let nextOrderNumber = 3;

const publicUser = ({ id, name, email, role, supplierId }) => ({
  id,
  name,
  email,
  role,
  supplierId: supplierId || null,
  active: demoUsers.find((user) => user.id === id)?.active !== false,
});

router.get('/health', (_request, response) => {
  response.json({ status: 'ok', service: 'airin-api', mode: 'demo' });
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

router.post('/auth/login', async (request, response) => {
  const { email, password } = request.body || {};

  if (typeof email !== 'string' || typeof password !== 'string') {
    return response.status(400).json({
      message: 'Email dan kata sandi wajib diisi.',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = demoUsers.find(
    (candidate) => candidate.email === normalizedEmail,
  );

  if (
    !user ||
    user.active === false ||
    !(await bcrypt.compare(
      password,
      user.passwordHash || (await bcrypt.hash(user.password, 10)),
    ))
  ) {
    return response.status(401).json({
      message: 'Email atau kata sandi tidak cocok.',
    });
  }

  return response.json({
    token: createToken(user),
    user: publicUser(user),
    demo: true,
  });
});

router.post('/auth/register', async (request, response) => {
  const { name, email, password } = request.body || {};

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

  if (
    demoUsers.some(
      (user) => user.email === email.trim().toLowerCase(),
    )
  ) {
    return response.status(409).json({
      message: 'Email sudah terdaftar.',
    });
  }

  const user = {
    id: nextUserId++,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    passwordHash: await bcrypt.hash(password, 10),
    role: 'customer',
    active: true,
  };

  demoUsers.push(user);

  return response.status(201).json({
    token: createToken(user),
    user: publicUser(user),
    demo: true,
  });
});

router.get('/auth/me', requireAuth, (request, response) => {
  const user = demoUsers.find(
    (candidate) => candidate.id === Number(request.auth.sub),
  );

  if (!user) {
    return response.status(401).json({
      message: 'Akun tidak ditemukan.',
    });
  }

  return response.json({
    user: publicUser(user),
    demo: true,
  });
});

// SUPPLIERS: Mengambil data langsung dari MySQL
router.get('/suppliers', async (request, response) => {
  try {
    const { q = '', category = '' } = request.query;
    const search = String(q).trim();
    const selectedCategory = String(category).trim();

    const [rows] = await getPool().query(
      `SELECT
        supplier_id,
        supplier_name,
        supplier_type,
        address,
        latitude,
        longitude,
        supports_delivery,
        supports_pickup,
        is_accepting_orders,
        is_active
      FROM water_suppliers
      WHERE is_active = 1
        AND (
          ? = ''
          OR supplier_name LIKE ?
          OR supplier_type LIKE ?
          OR address LIKE ?
        )
        AND (
          ? = ''
          OR ? = 'Semua'
          OR supplier_type = ?
        )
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

    const items = rows.map((supplier) => ({
      id: supplier.supplier_id,
      name: supplier.supplier_name,
      category: supplier.supplier_type,
      address: supplier.address,
      lat: supplier.latitude,
      lng: supplier.longitude,
      delivery: Boolean(supplier.supports_delivery),
      pickup: Boolean(supplier.supports_pickup),
      open: Boolean(supplier.is_accepting_orders),
      initials: supplier.supplier_name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase(),
      color: '#5B8FB9',
    }));

    response.json({ items, demo: false });
  } catch (error) {
    console.error('Supplier query failed:', error.message);

    response.status(500).json({
      message: 'Gagal mengambil data supplier dari database.',
    });
  }
});

router.get('/suppliers/:id', (request, response) => {
  const supplier = suppliers.find(
    (item) => item.id === Number(request.params.id),
  );

  if (!supplier) {
    return response.status(404).json({
      message: 'Supplier tidak ditemukan.',
    });
  }

  response.json({
    item: supplier,
    products: products.filter(
      (product) => product.supplierId === supplier.id,
    ),
    demo: true,
  });
});

router.get('/products', (request, response) => {
  const { supplierId, q = '' } = request.query;

  const items = products.filter((product) => {
    const supplierMatches =
      !supplierId || product.supplierId === Number(supplierId);

    return (
      supplierMatches &&
      `${product.name} ${product.size} ${product.category}`
        .toLowerCase()
        .includes(String(q).toLowerCase())
    );
  });

  response.json({
    items: items.map((item) => ({
      ...item,
      supplier: suppliers.find(
        (supplier) => supplier.id === item.supplierId,
      )?.name,
    })),
    demo: true,
  });
});

router.get('/orders', requireAuth, (request, response) => {
  const userOrders = orders.filter((order) => {
    if (request.auth.role === 'admin') return true;

    if (request.auth.role === 'supplier') {
      return order.supplierId === Number(request.auth.supplierId);
    }

    return order.customerId === Number(request.auth.sub);
  });

  response.json({ items: userOrders, demo: true });
});

router.post(
  '/orders',
  requireAuth,
  requireRole('customer'),
  (request, response) => {
    const {
      supplierId,
      items,
      method,
      address = '',
    } = request.body || {};

    const supplier = suppliers.find(
      (item) => item.id === Number(supplierId),
    );

    if (
      !supplier ||
      !Array.isArray(items) ||
      items.length === 0 ||
      !['Delivery', 'Pickup'].includes(method)
    ) {
      return response.status(400).json({
        message: 'Informasi checkout tidak lengkap.',
      });
    }

    if (
      (method === 'Delivery' && !supplier.delivery) ||
      (method === 'Pickup' && !supplier.pickup) ||
      (method === 'Delivery' && !address.trim())
    ) {
      return response.status(400).json({
        message: 'Metode pemenuhan atau alamat tidak valid.',
      });
    }

    const normalizedItems = [];

    for (const requested of items) {
      const product = products.find(
        (item) =>
          item.id === Number(requested.productId) &&
          item.supplierId === supplier.id,
      );

      const quantity = Number(requested.quantity);

      if (
        !product ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > product.stock
      ) {
        return response.status(400).json({
          message: 'Produk tidak tersedia atau jumlah melebihi stok.',
        });
      }

      normalizedItems.push({ product, quantity });
    }

    const subtotal = normalizedItems.reduce(
      (sum, item) => sum + item.product.price * item.quantity,
      0,
    );

    const deliveryFee = method === 'Delivery' ? 5000 : 0;

    const user = demoUsers.find(
      (item) => item.id === Number(request.auth.sub),
    );

    const order = {
      id: `AIR-2606-${String(nextOrderNumber++).padStart(3, '0')}`,
      customerId: user.id,
      customerName: user.name,
      supplierId: supplier.id,
      items: normalizedItems.map(({ product, quantity }) => {
        product.stock -= quantity;

        return {
          productId: product.id,
          name: product.name,
          quantity,
          price: product.price,
        };
      }),
      subtotal,
      deliveryFee,
      total: subtotal + deliveryFee,
      method,
      status: 'Menunggu konfirmasi',
      address: method === 'Delivery' ? address.trim() : '',
      createdAt: new Date().toISOString(),
    };

    orders.unshift(order);

    return response.status(201).json({
      item: order,
      demo: true,
    });
  },
);

router.patch(
  '/orders/:id/status',
  requireAuth,
  requireRole('supplier', 'admin'),
  (request, response) => {
    const order = orders.find(
      (item) => item.id === request.params.id,
    );

    if (!order) {
      return response.status(404).json({
        message: 'Pesanan tidak ditemukan.',
      });
    }

    if (
      request.auth.role === 'supplier' &&
      order.supplierId !== Number(request.auth.supplierId)
    ) {
      return response.status(403).json({
        message: 'Pesanan ini bukan milik supplier Anda.',
      });
    }

    const allowedStatuses = [
      'Menunggu konfirmasi',
      'Diproses',
      'Siap diambil',
      'Dalam pengantaran',
      'Selesai',
      'Dibatalkan',
    ];

    if (!allowedStatuses.includes(request.body?.status)) {
      return response.status(400).json({
        message: 'Status pesanan tidak valid.',
      });
    }

    order.status = request.body.status;

    return response.json({ item: order, demo: true });
  },
);

router.patch(
  '/products/:id/stock',
  requireAuth,
  requireRole('supplier', 'admin'),
  (request, response) => {
    const product = products.find(
      (item) => item.id === Number(request.params.id),
    );

    if (!product) {
      return response.status(404).json({
        message: 'Produk tidak ditemukan.',
      });
    }

    if (
      request.auth.role === 'supplier' &&
      product.supplierId !== Number(request.auth.supplierId)
    ) {
      return response.status(403).json({
        message: 'Produk ini bukan milik supplier Anda.',
      });
    }

    const stock = Number(request.body?.stock);

    if (!Number.isInteger(stock) || stock < 0) {
      return response.status(400).json({
        message: 'Stok harus berupa bilangan bulat positif.',
      });
    }

    product.stock = stock;

    return response.json({ item: product, demo: true });
  },
);

router.patch(
  '/products/:id/price',
  requireAuth,
  requireRole('supplier', 'admin'),
  (request, response) => {
    const product = products.find(
      (item) => item.id === Number(request.params.id),
    );

    if (!product) {
      return response.status(404).json({
        message: 'Produk tidak ditemukan.',
      });
    }

    if (
      request.auth.role === 'supplier' &&
      product.supplierId !== Number(request.auth.supplierId)
    ) {
      return response.status(403).json({
        message: 'Produk ini bukan milik supplier Anda.',
      });
    }

    const price = Number(request.body?.price);

    if (!Number.isInteger(price) || price < 1) {
      return response.status(400).json({
        message: 'Harga harus berupa angka positif.',
      });
    }

    product.price = price;

    return response.json({ item: product, demo: true });
  },
);

router.get(
  '/supplier/summary',
  requireAuth,
  requireRole('supplier'),
  (request, response) => {
    const supplierId = Number(request.auth.supplierId);

    response.json({
      products: products.filter(
        (product) => product.supplierId === supplierId,
      ),
      orders: orders.filter(
        (order) => order.supplierId === supplierId,
      ),
      demo: true,
    });
  },
);

router.get(
  '/admin/summary',
  requireAuth,
  requireRole('admin'),
  (_request, response) => {
    response.json({
      users: demoUsers.map(publicUser),
      suppliers,
      orders,
      demo: true,
    });
  },
);

router.patch(
  '/admin/users/:id',
  requireAuth,
  requireRole('admin'),
  (request, response) => {
    const user = demoUsers.find(
      (item) => item.id === Number(request.params.id),
    );

    if (!user) {
      return response.status(404).json({
        message: 'Pengguna tidak ditemukan.',
      });
    }

    if (user.id === Number(request.auth.sub)) {
      return response.status(400).json({
        message: 'Admin tidak dapat menonaktifkan akunnya sendiri.',
      });
    }

    if (typeof request.body?.active !== 'boolean') {
      return response.status(400).json({
        message: 'Status pengguna tidak valid.',
      });
    }

    user.active = request.body.active;

    return response.json({
      item: publicUser(user),
      demo: true,
    });
  },
);

router.patch(
  '/admin/suppliers/:id',
  requireAuth,
  requireRole('admin'),
  (request, response) => {
    const supplier = suppliers.find(
      (item) => item.id === Number(request.params.id),
    );

    if (!supplier) {
      return response.status(404).json({
        message: 'Supplier tidak ditemukan.',
      });
    }

    if (typeof request.body?.open !== 'boolean') {
      return response.status(400).json({
        message: 'Status supplier tidak valid.',
      });
    }

    supplier.open = request.body.open;

    return response.json({
      item: supplier,
      demo: true,
    });
  },
);

export default router;
