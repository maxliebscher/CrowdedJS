/**
 * An answer as angles for the joints of an ordinary skeleton, in radians and in
 * the figure's own space: yaw to its left, pitch upwards, roll to the right. The
 * angles of the head come on top of those of the upper body. Weights are applied.
 */
export function jointAngles(answer, out = {}) {
  const { look, yaw, pitch } = answer;
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
  const side = clamp(yaw * answer.bend, -0.7, 0.7);
  const up = clamp(pitch * answer.bend * 0.7, -0.15, 0.3);
  out.bodyYaw = side * look;
  out.bodyPitch = up * look - answer.lean;
  out.bodyRoll = answer.roll;
  out.headYaw = clamp(yaw - side, -1.3, 1.3) * look;
  out.headPitch = (pitch - up) * look + answer.lean * look;
  out.armShare = answer.arm;
  out.armYaw = Math.atan2(answer.armX, answer.armZ);
  out.armPitch = Math.asin(clamp(answer.armY, -1, 1));
  return out;
}
