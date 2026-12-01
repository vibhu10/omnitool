using System;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

internal static class ColorPicker
{
    private const int LeftMouseButton = 0x01;
    private const int RightMouseButton = 0x02;
    private const int SwapButtons = 23;
    private const int HoldMs = 550;
    private const int SessionMs = 120000;

    [StructLayout(LayoutKind.Sequential)]
    private struct Point
    {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int index);

    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out Point point);

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr window);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr window, IntPtr context);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("gdi32.dll")]
    private static extern uint GetPixel(IntPtr context, int x, int y);

    private sealed class Hold
    {
        private bool armed;
        private long startedAt = -1;

        public Hold(bool alreadyDown)
        {
            armed = !alreadyDown;
        }

        public bool Update(bool down, long now)
        {
            if (!down)
            {
                armed = true;
                startedAt = -1;
                return false;
            }

            if (!armed)
                return false;

            if (startedAt < 0)
                startedAt = now;

            return now - startedAt >= HoldMs;
        }
    }

    private static bool IsDown(int key)
    {
        return (GetAsyncKeyState(key) & 0x8000) != 0;
    }

    private static void UsePhysicalPixels()
    {
        try
        {
            if (SetProcessDpiAwarenessContext(new IntPtr(-4)))
                return;
        }
        catch (EntryPointNotFoundException) { }

        SetProcessDPIAware();
    }

    private static string ColorUnderCursor()
    {
        Point cursor;
        if (!GetCursorPos(out cursor))
            return null;

        IntPtr context = GetDC(IntPtr.Zero);
        if (context == IntPtr.Zero)
            return null;

        try
        {
            uint pixel = GetPixel(context, cursor.X, cursor.Y);
            if (pixel == 0xffffffff)
                return null;

            return string.Format(
                CultureInfo.InvariantCulture, "#{0:X2}{1:X2}{2:X2}",
                pixel & 0xff, (pixel >> 8) & 0xff, (pixel >> 16) & 0xff
            );
        }
        finally
        {
            ReleaseDC(IntPtr.Zero, context);
        }
    }

    private static bool TestHold()
    {
        Hold hold = new Hold(true);
        return !hold.Update(true, 1000) &&
               !hold.Update(false, 1020) &&
               !hold.Update(true, 1040) &&
               !hold.Update(true, 1589) &&
                hold.Update(true, 1590) &&
               !hold.Update(false, 1610) &&
               !hold.Update(true, 2000);
    }

    public static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--self-test")
            return TestHold() ? 0 : 1;

        UsePhysicalPixels();
        if (args.Length == 1 && args[0] == "--probe")
        {
            string sampled = ColorUnderCursor();
            if (sampled == null)
                return 2;
            Console.WriteLine(sampled);
            return 0;
        }

        if (args.Length != 0)
            return 1;

        int secondary = GetSystemMetrics(SwapButtons) != 0 ? LeftMouseButton : RightMouseButton;
        Stopwatch timer = Stopwatch.StartNew();
        Hold hold = new Hold(IsDown(secondary));
        while (timer.ElapsedMilliseconds < SessionMs)
        {
            if (hold.Update(IsDown(secondary), timer.ElapsedMilliseconds))
            {
                string sampled = ColorUnderCursor();
                if (sampled == null)
                    return 2;

                // Capture at the end of the hold, then let Windows deliver the release.
                long releaseDeadline = timer.ElapsedMilliseconds + 1500;
                while (timer.ElapsedMilliseconds < releaseDeadline && IsDown(secondary))
                    Thread.Sleep(16);

                Console.WriteLine(sampled);
                return 0;
            }
            Thread.Sleep(16);
        }

        return 0;
    }
}
