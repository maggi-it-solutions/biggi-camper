package de.biggi.camper;

import java.nio.ByteBuffer;

/** RuuviTag-Datenformat 5, gleiche Regeln wie parseRuuvi in logic.js. */
class Ruuvi {
    static final int MAKER = 0x0499;

    /** { Temperatur in Grad, Feuchte in Prozent oder NaN }, null bei anderen oder ungueltigen Daten. */
    static double[] parse(byte[] b) {
        if (b == null || b.length < 15 || b[0] != 5) return null;
        ByteBuffer v = ByteBuffer.wrap(b);
        int t = v.getShort(1), h = v.getShort(3) & 0xffff;
        return t == Short.MIN_VALUE ? null : new double[]{t * 0.005, h == 0xffff ? Double.NaN : h * 0.0025};
    }
}
