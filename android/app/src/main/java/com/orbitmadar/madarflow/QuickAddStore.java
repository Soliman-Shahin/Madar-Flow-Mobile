package com.orbitmadar.madarflow;

/**
 * What the home-screen widget asked for, until the web layer picks it up.
 * Kept in memory only: it is a tap on a button, not data, and a stale one is dropped.
 */
final class QuickAddStore {
    static final String ACTION = "com.orbitmadar.madarflow.QUICK_ADD";
    static final String EXTRA_KIND = "kind";
    /** The only things the widget can ask for; anything else is ignored. */
    private static final String[] KINDS = {"expense", "income", "scan"};
    private static final long MAX_AGE_MS = 2 * 60 * 1000L;

    private static String kind;
    private static long at;

    private QuickAddStore() {}

    static boolean isKnown(String k) {
        if (k == null) return false;
        for (String allowed : KINDS) if (allowed.equals(k)) return true;
        return false;
    }

    static synchronized void set(String k) {
        if (!isKnown(k)) return;
        kind = k;
        at = System.currentTimeMillis();
    }

    /** The waiting request, once, or null when there is none or it is too old. */
    static synchronized String take() {
        String k = kind;
        long when = at;
        kind = null;
        at = 0;
        if (k == null || System.currentTimeMillis() - when > MAX_AGE_MS) return null;
        return k;
    }
}
