package com.codex.waterdemo;

/** Track motion in the gyro frame. Only the horizontal reference needs magnetic north. */
final class SkyHeading {
    private static final long MAX_SKEW = 12_000_000L;
    private static final long TIMEOUT = 200_000_000L;
    private final float[] absolute = new float[9], game = new float[9];
    private long absoluteTime, gameTime, pairedTime;
    private boolean aligned, reliable;
    private double heading;

    void reset() {
        absoluteTime = gameTime = pairedTime = 0;
        aligned = false;
    }

    // Matrices map phone axes into world coordinates. Pair by sensor time, not
    // delivery time. Never publish an absolute event between two gyro frames.
    boolean update(boolean relative, long time, float[] m, boolean trusted, float[] output) {
        if (time <= (relative ? gameTime : absoluteTime)) return false;
        for (float v : m) if (!Float.isFinite(v)) return false;
        if (relative) {
            gameTime = time;
            System.arraycopy(m, 0, game, 0, 9);
        } else {
            absoluteTime = time;
            reliable = trusted;
            System.arraycopy(m, 0, absolute, 0, 9);
            if (gameTime == 0 || time - gameTime > TIMEOUT) {
                aligned = false;
                System.arraycopy(m, 0, output, 0, 9);
                return true;
            }
        }
        if (absoluteTime != 0 && absoluteTime != pairedTime && Math.abs(gameTime - absoluteTime) <= MAX_SKEW) {
            // Extract yaw from absolute * transpose(game), including at vertical pitch.
            double x = 0, y = 0;
            for (int i = 0; i < 3; i++) {
                x += absolute[i]*game[i] + absolute[i+3]*game[i+3];
                y += absolute[i+3]*game[i] - absolute[i]*game[i+3];
            }
            double measured = Math.atan2(y, x);
            if (!aligned) {
                heading = measured;
                aligned = true;
            } else if (reliable) {
                double error = measured - heading;
                error = Math.atan2(Math.sin(error), Math.cos(error));
                double dt = Math.min(.05, (absoluteTime - pairedTime) * 1e-9);
                double limit = Math.toRadians(2) * dt;
                heading += Math.max(-limit, Math.min(limit, error * -Math.expm1(-dt / 3)));
            }
            pairedTime = absoluteTime;
        }
        if (!relative && !aligned) {
            System.arraycopy(m, 0, output, 0, 9);
            return true;
        }
        if (!relative || !aligned) return false;
        double c = Math.cos(heading), s = Math.sin(heading);
        for (int i = 0; i < 3; i++) {
            output[i] = (float)(c*game[i] - s*game[i+3]);
            output[i+3] = (float)(s*game[i] + c*game[i+3]);
            output[i+6] = game[i+6];
        }
        return true;
    }
}
