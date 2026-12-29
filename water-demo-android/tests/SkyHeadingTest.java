package com.codex.waterdemo;

public class SkyHeadingTest {
    static float[] pose(double yaw, double tilt) {
        float c = (float)Math.cos(Math.toRadians(yaw)), s = (float)Math.sin(Math.toRadians(yaw));
        float a = (float)Math.cos(Math.toRadians(tilt)), b = (float)Math.sin(Math.toRadians(tilt));
        return new float[]{c,-s*a,s*b, s,c*a,-c*b, 0,b,a};
    }
    static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    static void near(float[] a, float[] b, double tolerance) {
        for(int i=0;i<9;i++) if(Math.abs(a[i]-b[i])>tolerance)
            throw new AssertionError(i+" expected "+b[i]+" got "+a[i]);
    }
    public static void main(String[] args) {
        SkyHeading h = new SkyHeading();
        float[] out = new float[9];
        long t=1_000_000_000L, step=10_000_000L;
        check(h.update(false,t,pose(179,90),true,out));
        check(h.update(true,t,pose(-35,90),true,out));
        near(out,pose(179,90),1e-6);
        for(int i=1;i<=100;i++){
            t+=step;
            // A 60-degree compass correction while rotating through north and vertical.
            check(!h.update(false,t,pose(179+3*i+60,90+i),true,out));
            check(h.update(true,t,pose(-35+3*i,90+i),true,out));
            near(out,pose(179+3*i+.02*i,90+i),1e-5);
        }
        t+=step;
        check(!h.update(false,t,pose(-100,45),false,out));
        check(h.update(true,t,pose(0,45),true,out));
        near(out,pose(216,45),1e-5);
        check(!h.update(true,t-step,pose(90,0),true,out));
        check(h.update(false,t+300_000_000L,pose(60,60),true,out));
        near(out,pose(60,60),1e-6);
        h.reset();
        check(!h.update(true,t,pose(0,0),true,out));
        check(!h.update(false,t,pose(-179,0),true,out));
        check(h.update(true,t+step,pose(2,0),true,out));
        near(out,pose(-177,0),1e-6);
        System.out.println("PASS gyro tracking, north calibration, magnetic step, wrap, tilt, fallback and reset");
    }
}
