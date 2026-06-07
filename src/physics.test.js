import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPaddleToHalf, resolvePaddleCollision, detectGoal, reflectPuckOnTable, moveBody } from './physics.js';

test('paddles stay inside their half of the table', () => {
  const table = { width: 1000, height: 500 };
  const left = { x: 999, y: -100, r: 40 };
  const right = { x: 1, y: 999, r: 40 };
  clampPaddleToHalf(left, table, 'left');
  clampPaddleToHalf(right, table, 'right');
  assert.equal(left.x <= 500 - 44, true);
  assert.equal(left.y, 44);
  assert.equal(right.x >= 500 + 44, true);
  assert.equal(right.y, 456);
});

test('paddle collision separates and accelerates puck without exceeding max speed', () => {
  const paddle = { x: 100, y: 100, vx: 900, vy: 0, r: 40, power: 1.2 };
  const puck = { x: 132, y: 100, vx: -20, vy: 0, r: 18 };
  const speed = resolvePaddleCollision(paddle, puck, 1400);
  assert.equal(speed > 0, true);
  assert.equal(Math.hypot(puck.vx, puck.vy) <= 1400.0001, true);
  assert.equal(puck.x >= 158, true);
});

test('goal is only detected after crossing the open slot', () => {
  const goal = { top: 180, bottom: 320 };
  assert.equal(detectGoal({ x: -12, y: 250, r: 10 }, 800, goal), 'right');
  assert.equal(detectGoal({ x: 812, y: 250, r: 10 }, 800, goal), 'left');
  assert.equal(detectGoal({ x: -12, y: 90, r: 10 }, 800, goal), null);
});

test('rails reflect puck outside the goal slot', () => {
  const puck = { x: -4, y: 80, vx: -600, vy: 0, r: 12 };
  const hit = reflectPuckOnTable(puck, { width: 800, height: 500 }, { top: 180, bottom: 320 });
  assert.equal(hit, true);
  assert.equal(puck.x, 12);
  assert.equal(puck.vx > 0, true);
});

test('low friction keeps motion fluid but caps impossible speed', () => {
  const puck = { x: 0, y: 0, vx: 3000, vy: 0 };
  moveBody(puck, 1 / 60, 0.32, 1200);
  assert.equal(Math.hypot(puck.vx, puck.vy) <= 1200.0001, true);
  assert.equal(puck.x > 0, true);
});
