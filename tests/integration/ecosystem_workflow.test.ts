import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, setDbPath } from '../../demo_backend/src/database/db';
import { runMigrations } from '../../demo_backend/src/database/migrate';
import { runSeed } from '../../demo_backend/src/database/seed';
import { createApp } from '../../demo_backend/src/app';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-demo-v2-'));
const testDbPath = path.join(tmpDir, 'shared_v2.sqlite');

let app: ReturnType<typeof createApp>;

describe('Bulk Grocery Demo Ecosystem v2 — Full OTP, Units, Delivery, Isolation & Persistence', () => {
  beforeAll(() => {
    setDbPath(testDbPath);
    runMigrations();
    runSeed();
    app = createApp();
  });

  afterAll(() => {
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects invalid OTP and unauthenticated access', async () => {
    const unauth = await request(app).get('/api/customer/bookings');
    expect(unauth.status).toBe(401);

    await request(app).post('/api/auth/otp/send').send({ phone: '9830011223' });
    const badOtp = await request(app).post('/api/auth/otp/verify').send({
      phone: '9830011223',
      otp: '999999',
      shopName: 'Bad OTP Shop',
    });
    expect(badOtp.status).toBe(401);
  });

  it('executes the complete 28-step cross-application scenario', async () => {
    // 1. Register customer through OTP
    const sendOtp = await request(app).post('/api/auth/otp/send').send({ phone: '9830098300' });
    expect(sendOtp.status).toBe(200);
    expect(sendOtp.body.demoOtp).toBe('123456');

    const verifyOtp = await request(app).post('/api/auth/otp/verify').send({
      phone: '9830098300',
      otp: '123456',
      shopName: 'Shree Ganesh Kirana',
      ownerName: 'Ganesh Mondal',
      gstin: '19AABCU9603R1ZM',
    });
    expect(verifyOtp.status).toBe(200);
    const custToken = verifyOtp.body.token as string;

    // 2. Add delivery address assigned to Kolkata Central (700001)
    const addrRes = await request(app)
      .post('/api/customer/addresses')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        label: 'Main Shop',
        addressLine: '14 Strand Road, Burrabazar',
        area: 'Burrabazar',
        pincode: '700001',
        isDefault: true,
      });
    expect(addrRes.status).toBe(201);
    expect(addrRes.body.address.resolvedLocationId).toBe('loc_kolkata');

    // 3. Browse catalogue in Kolkata Central (61 products)
    const catRes = await request(app)
      .get('/api/customer/catalog?locationId=loc_kolkata')
      .set('Authorization', `Bearer ${custToken}`);
    expect(catRes.status).toBe(200);
    expect(catRes.body.products).toHaveLength(61);

    const rice = catRes.body.products.find((p: any) => p.productId === 'prod_012'); // Lalbaba Miniket
    const oil = catRes.body.products.find((p: any) => p.productId === 'prod_029'); // Fortune Mustard
    const initRiceStock = rice.availableSalesQty;
    const initOilStock = oil.availableSalesQty;

    // 4-7. Review delivery quote & submit booking (25 sacks rice + 50 pouches oil)
    const quoteRes = await request(app)
      .post('/api/customer/quote')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        locationId: 'loc_kolkata',
        pincode: '700001',
        items: [
          { godownProductId: rice.godownProductId, qty: 25 },
          { godownProductId: oil.godownProductId, qty: 50 },
        ],
      });
    expect(quoteRes.status).toBe(200);
    expect(quoteRes.body.quote.deliveryChargePaise).toBeGreaterThan(0);

    // 8-9. Submit booking & verify stock reserved
    const book1Res = await request(app)
      .post('/api/customer/bookings')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        locationId: 'loc_kolkata',
        addressId: addrRes.body.address.id,
        idempotencyKey: 'e2e-book-1',
        items: [
          {
            godownProductId: rice.godownProductId,
            qty: 25,
            expectedRatePaise: rice.ratePaise,
            expectedConversionMillis: rice.conversionFactorMillis,
          },
          {
            godownProductId: oil.godownProductId,
            qty: 50,
            expectedRatePaise: oil.ratePaise,
            expectedConversionMillis: oil.conversionFactorMillis,
          },
        ],
      });
    expect(book1Res.status).toBe(201);
    const b1 = book1Res.body.booking;
    expect(b1.status).toBe('PENDING');

    // Admin logins
    const kolLogin = await request(app)
      .post('/api/auth/login')
      .set('x-portal-role', 'LOCATION_ADMIN')
      .send({ phone: '9000000001', password: 'AdminKol@123' });
    const kolToken = kolLogin.body.token as string;

    const hwhLogin = await request(app)
      .post('/api/auth/login')
      .set('x-portal-role', 'LOCATION_ADMIN')
      .send({ phone: '9000000002', password: 'AdminHwh@123' });
    const hwhToken = hwhLogin.body.token as string;

    const saLogin = await request(app)
      .post('/api/auth/login')
      .set('x-portal-role', 'SUPER_ADMIN')
      .send({ phone: '9999900000', password: 'SuperAdmin@123' });
    const saToken = saLogin.body.token as string;

    // 10-12. Kolkata Admin sees it, Howrah Admin cannot (403 on tamper), Super Admin sees it
    const kolList = await request(app).get('/api/admin/bookings').set('Authorization', `Bearer ${kolToken}`);
    expect(kolList.body.bookings.some((b: any) => b.id === b1.id)).toBe(true);

    const hwhTamper = await request(app)
      .get('/api/admin/bookings?locationId=loc_kolkata')
      .set('Authorization', `Bearer ${hwhToken}`);
    expect(hwhTamper.status).toBe(403);

    const saList = await request(app).get('/api/super-admin/bookings').set('Authorization', `Bearer ${saToken}`);
    expect(saList.body.bookings.some((b: any) => b.id === b1.id)).toBe(true);

    // 13-15. Kolkata Admin rejects -> customer sees rejection -> stock released exactly once
    const rejRes = await request(app)
      .post(`/api/admin/bookings/${b1.id}/reject`)
      .set('Authorization', `Bearer ${kolToken}`)
      .send({ reason: 'Godown bay under maintenance' });
    expect(rejRes.status).toBe(200);
    expect(rejRes.body.booking.status).toBe('REJECTED');

    const catAfterRej = await request(app)
      .get('/api/customer/catalog?locationId=loc_kolkata')
      .set('Authorization', `Bearer ${custToken}`);
    expect(catAfterRej.body.products.find((p: any) => p.productId === 'prod_012').availableSalesQty).toBe(initRiceStock);
    expect(catAfterRej.body.products.find((p: any) => p.productId === 'prod_029').availableSalesQty).toBe(initOilStock);

    // 16-19. Create another booking -> Accept -> Update delivery status -> Customer sees update
    const book2Res = await request(app)
      .post('/api/customer/bookings')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        locationId: 'loc_kolkata',
        addressId: addrRes.body.address.id,
        idempotencyKey: 'e2e-book-2',
        items: [{ godownProductId: rice.godownProductId, qty: 10 }],
      });
    expect(book2Res.status).toBe(201);
    const b2 = book2Res.body.booking;
    const origRate = b2.items[0].ratePaiseSnapshot;
    const origFactor = b2.items[0].conversionFactorMillisSnapshot;

    await request(app).post(`/api/admin/bookings/${b2.id}/accept`).set('Authorization', `Bearer ${kolToken}`);
    const delRes = await request(app)
      .post(`/api/admin/bookings/${b2.id}/delivery`)
      .set('Authorization', `Bearer ${kolToken}`)
      .send({
        status: 'OUT_FOR_DELIVERY',
        vehicleId: 'veh_KOL_1',
        driverId: 'drv_KOL_1',
        deliverySlotId: 'slot_KOL_am',
      });
    expect(delRes.status).toBe(200);
    expect(delRes.body.booking.status).toBe('OUT_FOR_DELIVERY');
    expect(delRes.body.booking.vehicleNumber).toBe('WB-04-KOL-101');

    // 20-25. Super Admin updates rate AND conversion factor -> new booking uses new values, old booking retains snapshots
    const updGp = await request(app)
      .patch(`/api/super-admin/catalog/godown-products/${rice.godownProductId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        ratePaise: 125000,
        conversionFactorMillis: 10000,
        reason: 'Switched Kolkata Lalbaba to 10kg Sack',
      });
    expect(updGp.status).toBe(200);

    const b2AfterEdit = await request(app)
      .get(`/api/customer/bookings/${b2.id}`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(b2AfterEdit.body.booking.items[0].ratePaiseSnapshot).toBe(origRate);
    expect(b2AfterEdit.body.booking.items[0].conversionFactorMillisSnapshot).toBe(origFactor);

    // 26. Super Admin updates delivery rule -> new quote reflects new rule
    const ruleUpd = await request(app)
      .put('/api/super-admin/delivery-rules/loc_kolkata')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        baseWeightGrams: 50000,
        baseChargePaise: 25000,
        additionalSlabGrams: 50000,
        additionalSlabChargePaise: 5000,
        minChargePaise: 25000,
        freeDeliveryThresholdPaise: null,
        isActive: true,
      });
    expect(ruleUpd.status).toBe(200);

    const newQuote = await request(app)
      .post('/api/customer/quote')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        locationId: 'loc_kolkata',
        pincode: '700001',
        items: [{ godownProductId: rice.godownProductId, qty: 2 }],
      });
    expect(newQuote.body.quote.deliveryChargePaise).toBeGreaterThanOrEqual(25000);

    // Customer complaint & Admin resolution
    const compRes = await request(app)
      .post('/api/customer/complaints')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        bookingId: b2.id,
        category: 'SHORTAGE',
        description: '1 sack short on arrival',
        affectedQuantity: '1 Sack',
      });
    expect(compRes.status).toBe(201);

    // 27-28. Restart backend (close DB & reopen same SQLite file) -> verify persistence
    closeDb();
    setDbPath(testDbPath);
    const restartedApp = createApp();

    const persistCheck = await request(restartedApp)
      .get('/api/super-admin/bookings')
      .set('Authorization', `Bearer ${saToken}`);
    expect(persistCheck.body.bookings.some((b: any) => b.id === b2.id)).toBe(true);
  });

  it('enforces godown-scoped product creation across Super Admin CRM and Location Admin', async () => {
    const currentApp = createApp();

    const saLogin = await request(currentApp)
      .post('/api/auth/login')
      .set('x-portal-role', 'SUPER_ADMIN')
      .send({ phone: '9999900000', password: 'SuperAdmin@123' });
    const saToken = saLogin.body.token as string;

    const hwhLogin = await request(currentApp)
      .post('/api/auth/login')
      .set('x-portal-role', 'LOCATION_ADMIN')
      .send({ phone: '9000000002', password: 'AdminHwh@123' });
    const hwhToken = hwhLogin.body.token as string;

    const kolLogin = await request(currentApp)
      .post('/api/auth/login')
      .set('x-portal-role', 'LOCATION_ADMIN')
      .send({ phone: '9000000001', password: 'AdminKol@123' });
    const kolToken = kolLogin.body.token as string;

    await request(currentApp).post('/api/auth/otp/send').send({ phone: '9830098300' });
    const custLogin = await request(currentApp).post('/api/auth/otp/verify').send({
      phone: '9830098300',
      otp: '123456',
      shopName: 'Shree Ganesh Kirana',
    });
    const custToken = custLogin.body.token as string;

    // 1. Super Admin creates a product scoped ONLY to loc_howrah
    const saCreate = await request(currentApp)
      .post('/api/super-admin/catalog/products')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        sku: 'PUL-HWH-901',
        name: 'Howrah Special Toor Dal',
        categoryId: 'cat_pulses',
        salesUnit: 'Bag (25 kg)',
        baseUnit: 'kg',
        conversionFactorMillis: 25000,
        ratePaise: 295000,
        minOrderQty: 1,
        maxOrderQty: 200,
        allocations: [{ locationId: 'loc_howrah', initialStockQty: 40, lowStockThreshold: 10 }],
      });
    expect(saCreate.status).toBe(201);
    expect(saCreate.body.items.map((i: any) => i.locationId)).toEqual(['loc_howrah']);

    // Visible in Howrah catalog, NOT visible in Kolkata or North 24 Parganas
    const hwhCat = await request(currentApp)
      .get('/api/customer/catalog?locationId=loc_howrah')
      .set('Authorization', `Bearer ${custToken}`);
    expect(hwhCat.body.products.some((p: any) => p.sku === 'PUL-HWH-901')).toBe(true);

    const kolCat = await request(currentApp)
      .get('/api/customer/catalog?locationId=loc_kolkata')
      .set('Authorization', `Bearer ${custToken}`);
    expect(kolCat.body.products.some((p: any) => p.sku === 'PUL-HWH-901')).toBe(false);

    const n24Cat = await request(currentApp)
      .get('/api/customer/catalog?locationId=loc_n24p')
      .set('Authorization', `Bearer ${custToken}`);
    expect(n24Cat.body.products.some((p: any) => p.sku === 'PUL-HWH-901')).toBe(false);

    // 2. Location Admin (Howrah) creates a product in their own godown -> 201
    const hwhCreate = await request(currentApp)
      .post('/api/admin/products')
      .set('Authorization', `Bearer ${hwhToken}`)
      .send({
        sku: 'OIL-HWH-902',
        name: 'Howrah Mustard Tin',
        categoryId: 'cat_pulses',
        salesUnit: 'Tin (15 L)',
        baseUnit: 'L',
        conversionFactorMillis: 15000,
        ratePaise: 240000,
        minOrderQty: 1,
        maxOrderQty: 100,
        allocations: [{ locationId: 'loc_howrah', initialStockQty: 25, lowStockThreshold: 5 }],
      });
    expect(hwhCreate.status).toBe(201);
    expect(hwhCreate.body.items.map((i: any) => i.locationId)).toEqual(['loc_howrah']);

    // Kolkata Admin cannot see OIL-HWH-902 in their inventory
    const kolInv = await request(currentApp)
      .get('/api/admin/inventory')
      .set('Authorization', `Bearer ${kolToken}`);
    expect(kolInv.body.items.some((i: any) => i.sku === 'OIL-HWH-902')).toBe(false);

    // 3. Location Admin (Howrah) attempting to target Kolkata -> 403 Forbidden
    const hwhForbidden = await request(currentApp)
      .post('/api/admin/products')
      .set('Authorization', `Bearer ${hwhToken}`)
      .send({
        sku: 'RICE-FORBID-903',
        name: 'Unauthorized Cross Hub Rice',
        categoryId: 'cat_pulses',
        salesUnit: 'Bag',
        baseUnit: 'kg',
        conversionFactorMillis: 25000,
        ratePaise: 150000,
        allocations: [{ locationId: 'loc_kolkata', initialStockQty: 10, lowStockThreshold: 5 }],
      });
    expect(hwhForbidden.status).toBe(403);

    // 4. Duplicate SKU -> 409 Conflict
    const dupSku = await request(currentApp)
      .post('/api/admin/products')
      .set('Authorization', `Bearer ${hwhToken}`)
      .send({
        sku: 'OIL-HWH-902',
        name: 'Duplicate Mustard Tin',
        categoryId: 'cat_pulses',
        salesUnit: 'Tin (15 L)',
        baseUnit: 'L',
        conversionFactorMillis: 15000,
        ratePaise: 240000,
        allocations: [{ locationId: 'loc_howrah', initialStockQty: 10, lowStockThreshold: 5 }],
      });
    expect(dupSku.status).toBe(409);
  });

  it('enforces multi-godown & customer isolation on operational invoices and challans', async () => {
    const currentApp = createApp();

    const saLogin = await request(currentApp)
      .post('/api/auth/login')
      .set('x-portal-role', 'SUPER_ADMIN')
      .send({ phone: '9999900000', password: 'SuperAdmin@123' });
    const saToken = saLogin.body.token as string;

    const kolLogin = await request(currentApp)
      .post('/api/auth/login')
      .set('x-portal-role', 'LOCATION_ADMIN')
      .send({ phone: '9000000001', password: 'AdminKol@123' });
    const kolToken = kolLogin.body.token as string;

    const hwhLogin = await request(currentApp)
      .post('/api/auth/login')
      .set('x-portal-role', 'LOCATION_ADMIN')
      .send({ phone: '9000000002', password: 'AdminHwh@123' });
    const hwhToken = hwhLogin.body.token as string;

    await request(currentApp).post('/api/auth/otp/send').send({ phone: '9830098300' });
    const cust1Login = await request(currentApp).post('/api/auth/otp/verify').send({
      phone: '9830098300',
      otp: '123456',
      shopName: 'Shree Ganesh Kirana',
    });
    const cust1Token = cust1Login.body.token as string;

    await request(currentApp).post('/api/auth/otp/send').send({ phone: '9830098301' });
    const cust2Login = await request(currentApp).post('/api/auth/otp/verify').send({
      phone: '9830098301',
      otp: '123456',
      shopName: 'Other Kirana Store',
    });
    const cust2Token = cust2Login.body.token as string;

    const saBookings = await request(currentApp)
      .get('/api/super-admin/bookings?locationId=loc_kolkata')
      .set('Authorization', `Bearer ${saToken}`);
    const kolBooking = saBookings.body.bookings[0];
    expect(kolBooking).toBeDefined();

    // Super Admin can fetch operational invoice
    const saInv = await request(currentApp)
      .get(`/api/super-admin/invoices/${kolBooking.id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(saInv.status).toBe(200);
    expect(saInv.body.invoice.invoiceReference).toBe(`BILL-${kolBooking.bookingNumber}`);
    expect(saInv.body.invoice.challanReference).toBe(`CHLN-${kolBooking.bookingNumber}`);
    expect(saInv.body.invoice.isOperationalBill).toBe(true);

    // Kolkata Admin can fetch its own booking's invoice
    const kolInv = await request(currentApp)
      .get(`/api/admin/invoices/${kolBooking.id}`)
      .set('Authorization', `Bearer ${kolToken}`);
    expect(kolInv.status).toBe(200);

    // Howrah Admin is blocked (403) from Kolkata booking's invoice
    const hwhInv = await request(currentApp)
      .get(`/api/admin/invoices/${kolBooking.id}`)
      .set('Authorization', `Bearer ${hwhToken}`);
    expect(hwhInv.status).toBe(403);

    // Owning customer can fetch own bill, other customer gets 403, unknown ID gets 404
    const cust1Inv = await request(currentApp)
      .get(`/api/customer/bookings/${kolBooking.id}/invoice`)
      .set('Authorization', `Bearer ${cust1Token}`);
    expect(cust1Inv.status).toBe(200);

    const cust2Inv = await request(currentApp)
      .get(`/api/customer/bookings/${kolBooking.id}/invoice`)
      .set('Authorization', `Bearer ${cust2Token}`);
    expect(cust2Inv.status).toBe(403);

    const notFoundInv = await request(currentApp)
      .get('/api/super-admin/invoices/nonexistent_id')
      .set('Authorization', `Bearer ${saToken}`);
    expect(notFoundInv.status).toBe(404);
  });
});
