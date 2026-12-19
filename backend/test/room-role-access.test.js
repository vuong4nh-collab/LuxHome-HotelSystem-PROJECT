'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const roomRoutes = require('../src/modules/rooms/rooms.routes');
const { createRoom, updateRoom, uploadRoomThumbnail } = require('../src/modules/rooms/rooms.controller');
const { Room } = require('../src/models');

const makeRes = () => {
  const res = {};
  res.status = (status) => { res.statusCode = status; return res; };
  res.json = (body) => { res.body = body; };
  return res;
};

test('only Admin is authorized by the room creation route', () => {
  const routeLayer = roomRoutes.stack.find((layer) =>
    layer.route?.path === '/' && layer.route.methods.post
  );
  assert.ok(routeLayer, 'room creation route should exist');

  let receptionistStatus;
  let receptionistPassed = false;
  routeLayer.route.stack[0].handle(
    { user: { role: { name: 'Receptionist' } } },
    {
      status(status) { receptionistStatus = status; return this; },
      json() {},
    },
    () => { receptionistPassed = true; }
  );
  assert.equal(receptionistStatus, 403);
  assert.equal(receptionistPassed, false);

  let adminPassed = false;
  routeLayer.route.stack[0].handle(
    { user: { role: { name: 'Admin' } } },
    { status() { return this; }, json() {} },
    () => { adminPassed = true; }
  );
  assert.equal(adminPassed, true);
});

test('createRoom ignores fields outside the room creation allowlist', async () => {
  const originals = { create: Room.create, findByPk: Room.findByPk };
  let createdData;
  Room.create = async (data) => {
    createdData = data;
    return { id: 5 };
  };
  Room.findByPk = async () => ({ id: 5 });

  try {
    const res = makeRes();
    await createRoom({
      body: {
        room_type_id: 3,
        hotel_branch_id: 4,
        room_number: '401',
        floor: 4,
        id: 999,
        created_at: '2000-01-01',
        user_id: 1,
      },
    }, res, (error) => { throw error; });

    assert.equal(res.statusCode, 201);
    assert.deepEqual(createdData, {
      room_type_id: 3,
      hotel_branch_id: 4,
      room_number: '401',
      floor: 4,
    });
  } finally {
    Room.create = originals.create;
    Room.findByPk = originals.findByPk;
  }
});

test('createRoom rejects non-object request bodies', async () => {
  let caughtError;
  await createRoom({ body: [{ room_type_id: 3 }] }, makeRes(), (error) => { caughtError = error; });
  assert.equal(caughtError.statusCode, 400);
});

test('only Admin is authorized by the room thumbnail upload route', () => {
  const routeLayer = roomRoutes.stack.find((layer) =>
    layer.route?.path === '/thumbnail' && layer.route.methods.post
  );
  assert.ok(routeLayer, 'room thumbnail upload route should exist');

  let receptionistStatus;
  let receptionistPassed = false;
  routeLayer.route.stack[0].handle(
    { user: { role: { name: 'Receptionist' } } },
    {
      status(status) { receptionistStatus = status; return this; },
      json() {},
    },
    () => { receptionistPassed = true; }
  );
  assert.equal(receptionistStatus, 403);
  assert.equal(receptionistPassed, false);

  let adminPassed = false;
  routeLayer.route.stack[0].handle(
    { user: { role: { name: 'Admin' } } },
    { status() { return this; }, json() {} },
    () => { adminPassed = true; }
  );
  assert.equal(adminPassed, true);
});

test('updateRoom allowlists fields and saves or clears valid image_url', async () => {
  const originalFindByPk = Room.findByPk;
  let updatedData;
  const mockRoom = {
    id: 2,
    async update(data) { updatedData = data; },
  };
  Room.findByPk = async () => mockRoom;

  try {
    const res = makeRes();
    await updateRoom({
      params: { id: '2' },
      body: {
        room_number: '102',
        floor: 1,
        image_url: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?w=800',
        id: 999,
        user_id: 1,
      },
    }, res, (error) => { throw error; });

    assert.equal(res.body.success, true);
    assert.deepEqual(updatedData, {
      room_number: '102',
      floor: 1,
      image_url: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?w=800',
    });

    await updateRoom({
      params: { id: '2' },
      body: { image_url: '   ' },
    }, res, (error) => { throw error; });
    assert.deepEqual(updatedData, { image_url: null });
  } finally {
    Room.findByPk = originalFindByPk;
  }
});

test('updateRoom rejects invalid image_url protocols and oversized URLs', async () => {
  const originalFindByPk = Room.findByPk;
  Room.findByPk = async () => ({ id: 2, async update() {} });

  try {
    let err1;
    await updateRoom({
      params: { id: '2' },
      body: { image_url: 'javascript:alert(1)' },
    }, makeRes(), (error) => { err1 = error; });
    assert.equal(err1.statusCode, 400);

    let err2;
    await updateRoom({
      params: { id: '2' },
      body: { image_url: '/uploads/../../etc/passwd' },
    }, makeRes(), (error) => { err2 = error; });
    assert.equal(err2.statusCode, 400);

    let err3;
    await updateRoom({
      params: { id: '2' },
      body: { image_url: `https://example.com/${'a'.repeat(260)}.jpg` },
    }, makeRes(), (error) => { err3 = error; });
    assert.equal(err3.statusCode, 400);
  } finally {
    Room.findByPk = originalFindByPk;
  }
});

test('uploadRoomThumbnail rejects non-image payloads', async () => {
  let caughtError;
  await uploadRoomThumbnail(
    { body: { image_data: 'data:text/plain;base64,SGVsbG8=' } },
    makeRes(),
    (error) => { caughtError = error; }
  );
  assert.equal(caughtError.statusCode, 400);
});
