'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const roomRoutes = require('../src/modules/rooms/rooms.routes');
const { createRoom } = require('../src/modules/rooms/rooms.controller');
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
