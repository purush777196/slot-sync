const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate, createAppointment } = require('../helpers/testFactories');

test('Notifications outbox/reminders, Finance lifecycle APIs, and CRM notes/tags/tickets HTTP integration', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const admin = createUserWithRole(db, 'ADMIN');
    const crmMgr = createUserWithRole(db, 'CRM_MANAGER');
    const finMgr = createUserWithRole(db, 'FINANCE_MANAGER');
    const customer = createUserWithRole(db, 'CUSTOMER');
    const today = futureDate(0);
    const tomorrow = futureDate(1);

    const apptToday = createAppointment(db, {
      provider_id: 1,
      service_id: 1,
      date: tomorrow,
      time_slot: '09:00',
      client_name: customer.fullName,
      client_email: customer.email,
      status: 'Confirmed',
    });

    // 1. Notifications sync, log & 24h reminders batch
    assert.equal((await apiJson(srv.baseUrl, '/api/notifications/sync', { method: 'POST', user: admin })).status, 200);
    const customNotif = await apiJson(srv.baseUrl, '/api/notifications', {
      method: 'POST',
      user: crmMgr,
      body: { recipient: customer.email, type: 'Confirmation', message: 'Confirmed manually', appointment_id: apptToday.id },
    });
    assert.equal(customNotif.status, 201);

    const reminders = await apiJson(srv.baseUrl, '/api/notifications/send-reminders', {
      method: 'POST',
      user: admin,
      body: { targetDate: tomorrow },
    });
    assert.equal(reminders.status, 200);
    assert.equal(reminders.data.sentCount, 1);
    assert.ok((await apiJson(srv.baseUrl, '/api/notifications?type=Reminder', { user: admin })).data.notifications.length >= 1);

    // 2. Finance coupons, expenses, commissions, refunds, reconciliation & CSV reports via HTTP
    const cat = await apiJson(srv.baseUrl, '/api/finance/expense-categories', {
      method: 'POST',
      user: finMgr,
      body: { name: 'Lab Supplies', description: 'Medical consumables' },
    });
    assert.equal(cat.status, 201);

    const exp = await apiJson(srv.baseUrl, '/api/finance/expenses', {
      method: 'POST',
      user: finMgr,
      body: { categoryId: cat.data.category.id, vendorName: 'MedSupply Co', amountCents: 4500, expenseDate: today, description: 'Gloves', approvalStatus: 'approved' },
    });
    assert.equal(exp.status, 201);
    assert.equal((await apiJson(srv.baseUrl, `/api/finance/expenses/${exp.data.expense.id}`, {
      method: 'PATCH', user: finMgr, body: { vendorName: 'MedSupply Updated' },
    })).status, 200);

    const coupon = await apiJson(srv.baseUrl, '/api/finance/coupons', {
      method: 'POST',
      user: finMgr,
      body: { code: 'SAVE10', discountType: 'percentage', discountValue: 10, maxDiscountCents: 2000, usageLimit: 5, startDate: today, expiryDate: tomorrow, active: true },
    });
    assert.equal(coupon.status, 201);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/coupons/validate', {
      method: 'POST', user: finMgr, body: { code: 'SAVE10', subtotalCents: 12000 },
    })).status, 200);

    const rule = await apiJson(srv.baseUrl, '/api/finance/commissions/rules', {
      method: 'POST', user: finMgr, body: { providerId: 1, commissionType: 'percentage', ratePct: 20 },
    });
    assert.equal(rule.status, 201);

    const inv = await apiJson(srv.baseUrl, '/api/finance/invoices', {
      method: 'POST', user: finMgr, body: { appointmentId: apptToday.id, dueDate: tomorrow, couponCode: 'SAVE10', taxRatePct: 5, status: 'issued' },
    });
    assert.equal(inv.status, 201);

    const pay = await apiJson(srv.baseUrl, '/api/finance/payments', {
      method: 'POST', user: finMgr, body: { invoiceId: inv.data.invoice.id, amountCents: inv.data.invoice.totalCents, method: 'cash', paymentDate: today },
    });
    assert.equal(pay.status, 201);

    const refund = await apiJson(srv.baseUrl, '/api/finance/refunds', {
      method: 'POST', user: finMgr, body: { paymentId: pay.data.payment.id, amountCents: 500, reason: 'Billing adjustment' },
    });
    assert.equal(refund.status, 201);
    assert.equal((await apiJson(srv.baseUrl, `/api/finance/refunds/${refund.data.refund.id}/status`, {
      method: 'PATCH', user: finMgr, body: { status: 'processed' },
    })).status, 200);

    const comm = await apiJson(srv.baseUrl, `/api/finance/commissions/providers/1?startDate=${today}&endDate=${today}`, { user: finMgr });
    assert.equal(comm.status, 200);

    assert.equal((await apiJson(srv.baseUrl, '/api/finance/reconciliation', {
      method: 'POST', user: finMgr, body: { reconciliationDate: today, cashActualCents: inv.data.invoice.totalCents, notes: 'Closed EOD' },
    })).status, 201);
    assert.equal((await apiJson(srv.baseUrl, `/api/finance/reports?reportType=profit-loss&startDate=${today}&endDate=${tomorrow}`, { user: finMgr })).status, 200);
    assert.equal((await apiJson(srv.baseUrl, `/api/finance/reports/export?reportType=profit-loss&startDate=${today}&endDate=${tomorrow}`, { user: finMgr })).status, 200);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/expenses/export', { user: finMgr })).status, 200);

    // 3. CRM notes, tags, segments, customer support portal & internal note privacy
    const note = await apiJson(srv.baseUrl, `/api/crm/customers/${customer.customerId}/notes`, {
      method: 'POST', user: crmMgr, body: { category: 'general', content: 'VIP follow-up', isImportant: true },
    });
    assert.equal(note.status, 201);

    const tag = await apiJson(srv.baseUrl, '/api/crm/tags', {
      method: 'POST', user: crmMgr, body: { name: 'VIP', color: '#2563eb' },
    });
    assert.equal(tag.status, 201);
    assert.equal((await apiJson(srv.baseUrl, `/api/crm/customers/${customer.customerId}/tags`, {
      method: 'POST', user: crmMgr, body: { tagId: tag.data.tag.id },
    })).status, 201);

    // Customer portal support ticket + staff internal note stays hidden from customer
    const tkt = await apiJson(srv.baseUrl, '/api/support/tickets', {
      method: 'POST',
      user: customer,
      body: { customerId: customer.customerId, subject: 'Receipt question', description: 'Need tax copy', category: 'billing', priority: 'medium' },
    });
    assert.equal(tkt.status, 201);

    assert.equal((await apiJson(srv.baseUrl, `/api/crm/tickets/${tkt.data.ticket.id}/messages`, {
      method: 'POST', user: crmMgr, body: { message: 'INTERNAL ONLY: verify billing id', isInternal: true },
    })).status, 201);

    const custTktView = await apiJson(srv.baseUrl, `/api/support/tickets/${tkt.data.ticket.id}`, { user: customer });
    assert.equal(custTktView.status, 200);
    assert.equal(custTktView.data.messages.some(m => m.message.includes('INTERNAL ONLY')), false);

    // Export security
    const crmExport = await apiJson(srv.baseUrl, '/api/crm/export', { user: crmMgr });
    assert.equal(crmExport.status, 200);

    // 4. Finance trends, analytics, billable appointments, & audit logs
    assert.equal((await apiJson(srv.baseUrl, `/api/finance/trends?startDate=${today}&endDate=${tomorrow}`, { user: finMgr })).status, 200);
    assert.equal((await apiJson(srv.baseUrl, `/api/finance/analytics?startDate=${today}&endDate=${tomorrow}`, { user: finMgr })).status, 200);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/billable-appointments', { user: finMgr })).status, 200);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/audit-logs', { user: finMgr })).status, 200);

    // 5. Analytics sub-endpoints & CSV export
    for (const ep of ['/providers', '/services', '/customers', '/peak-hours', '/utilization', '/cancellations', '/waitlist', '/forecast', '/insights', '/export']) {
      const r = await apiJson(srv.baseUrl, `/api/analytics${ep}?startDate=${today}&endDate=${tomorrow}`, { user: admin });
      assert.equal(r.status, 200, `Expected 200 for /api/analytics${ep}`);
    }

    // 6. Session listing, password change revocation, and re-login
    const sessList = await apiJson(srv.baseUrl, '/api/auth/sessions', { user: customer });
    assert.equal(sessList.status, 200);
    assert.equal(sessList.data.sessions.length >= 1, true);

    const cpRes = await apiJson(srv.baseUrl, '/api/auth/change-password', {
      method: 'POST',
      user: customer,
      body: { currentPassword: customer.password, newPassword: 'NewStrongPass9!' },
    });
    assert.equal(cpRes.status, 200);
    assert.equal((await apiJson(srv.baseUrl, '/api/auth/me', { user: customer })).status, 401);
  } finally {
    await srv.close();
    cleanup();
  }
});
