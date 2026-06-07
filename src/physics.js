export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const hypot = (x, y) => Math.hypot(x, y);

export function reflectPuckOnTable(puck, table, goal) {
  const { width, height } = table;
  let wallHit = false;

  // Top / bottom rails always collide.
  if (puck.y - puck.r < 0) {
    puck.y = puck.r;
    puck.vy = Math.abs(puck.vy) * 0.95;
    wallHit = true;
  }
  if (puck.y + puck.r > height) {
    puck.y = height - puck.r;
    puck.vy = -Math.abs(puck.vy) * 0.95;
    wallHit = true;
  }

  // Left / right walls collide except inside the goal slot.
  const inGoalSlot = puck.y > goal.top && puck.y < goal.bottom;
  if (puck.x - puck.r < 0 && !inGoalSlot) {
    puck.x = puck.r;
    puck.vx = Math.abs(puck.vx) * 0.96;
    wallHit = true;
  }
  if (puck.x + puck.r > width && !inGoalSlot) {
    puck.x = width - puck.r;
    puck.vx = -Math.abs(puck.vx) * 0.96;
    wallHit = true;
  }
  return wallHit;
}

export function detectGoal(puck, width, goal) {
  if (puck.x + puck.r < 0 && puck.y > goal.top && puck.y < goal.bottom) return 'right';
  if (puck.x - puck.r > width && puck.y > goal.top && puck.y < goal.bottom) return 'left';
  return null;
}

export function speedCap(body, maxSpeed) {
  const speed = hypot(body.vx, body.vy);
  if (speed > maxSpeed) {
    body.vx = (body.vx / speed) * maxSpeed;
    body.vy = (body.vy / speed) * maxSpeed;
  }
  return Math.min(speed, maxSpeed);
}

export function moveBody(body, dt, friction, maxSpeed) {
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  const drag = Math.max(0, 1 - friction * dt);
  body.vx *= drag;
  body.vy *= drag;
  return speedCap(body, maxSpeed);
}

export function clampPaddleToHalf(paddle, table, side) {
  const margin = paddle.r + 4;
  paddle.y = clamp(paddle.y, margin, table.height - margin);
  if (side === 'left') {
    paddle.x = clamp(paddle.x, margin, table.width / 2 - margin);
  } else {
    paddle.x = clamp(paddle.x, table.width / 2 + margin, table.width - margin);
  }
}

export function resolvePaddleCollision(paddle, puck, maxSpeed) {
  const dx = puck.x - paddle.x;
  const dy = puck.y - paddle.y;
  const dist = Math.max(0.0001, hypot(dx, dy));
  const minDist = paddle.r + puck.r;
  if (dist >= minDist) return 0;

  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;
  puck.x += nx * overlap;
  puck.y += ny * overlap;

  const relativeVx = puck.vx - paddle.vx;
  const relativeVy = puck.vy - paddle.vy;
  const closingSpeed = relativeVx * nx + relativeVy * ny;
  const paddleSpeed = hypot(paddle.vx, paddle.vy);
  const force = (0.72 + paddle.power) * Math.max(260, paddleSpeed * 1.05);

  if (closingSpeed < 0) {
    puck.vx -= (1.72 * closingSpeed) * nx;
    puck.vy -= (1.72 * closingSpeed) * ny;
  }

  puck.vx += nx * force;
  puck.vy += ny * force;
  speedCap(puck, maxSpeed);
  return hypot(puck.vx, puck.vy);
}
