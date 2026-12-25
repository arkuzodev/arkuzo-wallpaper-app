using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed partial class WindowWidgetManager
    {
        private void ApplyPinnedWindowStyles(ActivePinnedWindow apw, Rectangle targetRect)
        {
            IntPtr hwnd = apw.Hwnd;
            long newStyle = apw.OrigStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_MAXIMIZE | WS_MINIMIZE);
            long newExStyle = apw.OrigExStyle & ~(WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE | WS_EX_TOPMOST);

            if (_store.HidePinnedFromTaskbar)
            {
                newExStyle = (newExStyle | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
            }

            bool toggleHide = _store.HidePinnedFromTaskbar && ((apw.OrigExStyle & WS_EX_TOOLWINDOW) == 0);
            if (toggleHide) ShowWindow(hwnd, SW_HIDE);

            SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(newStyle));
            SetWindowLongPtr64(hwnd, GWL_EXSTYLE, new IntPtr(newExStyle));

            ApplyFramelessDwmAttributes(hwnd);

            if (toggleHide) ShowWindow(hwnd, SW_SHOWNOACTIVATE);

            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            PlaceVisible(apw, zAfter, targetRect, newStyle);

            RECT actualR;
            if (GetWindowRect(hwnd, out actualR))
            {
                Rectangle scr = MonitorLayout.Find(MonitorLayout.Current(), apw.Config.Monitor).Bounds;
                Rectangle vis = ToVisible(actualR, apw.Insets);
                int vx = vis.X;
                int vy = vis.Y;
                int vw = vis.Width;
                int vh = vis.Height;
                bool shifted = false;
                if (vx + vw > scr.Right - 8) { vx = Math.Max(scr.Left + 8, scr.Right - 8 - vw); shifted = true; }
                if (vy + vh > scr.Bottom - 8) { vy = Math.Max(scr.Top + 8, scr.Bottom - 8 - vh); shifted = true; }
                if (shifted)
                {
                    Rectangle outer = ToOuter(new Rectangle(vx, vy, vw, vh), apw.Insets);
                    SetWindowPos(hwnd, zAfter, outer.X, outer.Y, outer.Width, outer.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                    ApplyCleanClipRegion(apw);
                }
            }
        }

        private static Rectangle ToVisible(RECT outer, Padding p)
        {
            return Rectangle.FromLTRB(outer.Left + p.Left, outer.Top + p.Top, outer.Right - p.Right, outer.Bottom - p.Bottom);
        }

        private static Rectangle ToOuter(Rectangle visible, Padding p)
        {
            return Rectangle.FromLTRB(visible.Left - p.Left, visible.Top - p.Top, visible.Right + p.Right, visible.Bottom + p.Bottom);
        }

        // Sizes the window so that its visible part fills the rectangle.
        private void PlaceVisible(ActivePinnedWindow apw, IntPtr zAfter, Rectangle visible, long framelessStyle)
        {
            bool restoreThick = (apw.OrigStyle & WS_THICKFRAME) != 0;
            // The border is only known once the window has its new size (and DPI), so a change needs a second pass.
            for (int pass = 0; pass < 2; pass++)
            {
                Padding before = apw.Insets;
                ResizeFramelessWindow(apw.Hwnd, zAfter, ToOuter(visible, before), framelessStyle, restoreThick);
                ApplyCleanClipRegion(apw);
                if (apw.Insets == before) return;
            }
        }

        private static void ResizeFramelessWindow(IntPtr hwnd, IntPtr zAfter, Rectangle targetRect, long framelessStyle, bool allowThickFallback)
        {
            RECT beforeR;
            int beforeW = 0, beforeH = 0;
            if (GetWindowRect(hwnd, out beforeR))
            {
                beforeW = beforeR.Right - beforeR.Left;
                beforeH = beforeR.Bottom - beforeR.Top;
            }

            // Fast path: keep WS_THICKFRAME stripped so WinUI3/WebView2/Chrome receive the full frameless ClientRect WM_SIZE
            SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(framelessStyle));
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            SetWindowPos(hwnd, zAfter, targetRect.X, targetRect.Y, targetRect.Width, targetRect.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);

            RECT afterR;
            int afterW = 0, afterH = 0;
            if (GetWindowRect(hwnd, out afterR))
            {
                afterW = afterR.Right - afterR.Left;
                afterH = afterR.Bottom - afterR.Top;
            }

            bool matchedTarget = Math.Abs(afterW - targetRect.Width) <= 2 && Math.Abs(afterH - targetRect.Height) <= 2;
            if (matchedTarget)
            {
                // If outer size didn't change (e.g. initial pin at same size), nudge 1px so child bridges re-layout to full client rect
                if (afterW == beforeW && afterH == beforeH && afterW > 60)
                {
                    SetWindowPos(hwnd, IntPtr.Zero, targetRect.X, targetRect.Y, targetRect.Width - 1, targetRect.Height, SWP_NOZORDER | SWP_NOACTIVATE);
                    SetWindowPos(hwnd, zAfter, targetRect.X, targetRect.Y, targetRect.Width, targetRect.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                }
                return;
            }

            if (allowThickFallback)
            {
                // SDL2/Steam fallback: temporarily restore WS_THICKFRAME so WM_GETMINMAXINFO allows resize to targetRect
                SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(framelessStyle | WS_THICKFRAME));
                SetWindowPos(hwnd, zAfter, targetRect.X, targetRect.Y, targetRect.Width, targetRect.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(framelessStyle));
                SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);

                RECT cr;
                if (GetClientRect(hwnd, out cr))
                {
                    int cw = Math.Max(1, cr.Right - cr.Left);
                    int ch = Math.Max(1, cr.Bottom - cr.Top);
                    PostMessage(hwnd, WM_SIZE, IntPtr.Zero, new IntPtr((ch << 16) | (cw & 0xFFFF)));
                }
                RedrawWindow(hwnd, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN | RDW_UPDATENOW);
            }
        }

        private void ScheduleChildFillSettle(ActivePinnedWindow apw)
        {
            if (_disposed || apw == null || !IsWindow(apw.Hwnd)) return;
            ScheduleSingleSettleTick(apw, 180);
            ScheduleSingleSettleTick(apw, 480);
        }

        private void ScheduleSingleSettleTick(ActivePinnedWindow apw, int delayMs)
        {
            Timer t = new Timer();
            t.Interval = delayMs;
            t.Tick += delegate
            {
                t.Stop();
                t.Dispose();
                if (_disposed || !IsWindow(apw.Hwnd) || !_active.ContainsKey(apw.Config.Id)) return;
                RECT cr;
                if (!GetClientRect(apw.Hwnd, out cr)) return;
                int cw = cr.Right - cr.Left;
                int ch = cr.Bottom - cr.Top;
                if (cw <= 60 || ch <= 60) return;

                bool hasSmallerChild = false;
                EnumChildWindows(apw.Hwnd, delegate(IntPtr chWnd, IntPtr lParam)
                {
                    if (!IsWindowVisible(chWnd)) return true;
                    RECT cwr;
                    if (GetWindowRect(chWnd, out cwr))
                    {
                        int chw = cwr.Right - cwr.Left;
                        int chh = cwr.Bottom - cwr.Top;
                        if (chw > 100 && chh > 100 && (cw - chw > 2 || ch - chh > 2))
                        {
                            hasSmallerChild = true;
                            return false;
                        }
                    }
                    return true;
                }, IntPtr.Zero);

                if (hasSmallerChild)
                {
                    RECT wr;
                    if (GetWindowRect(apw.Hwnd, out wr))
                    {
                        int w = wr.Right - wr.Left;
                        int h = wr.Bottom - wr.Top;
                        IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
                        SetWindowPos(apw.Hwnd, IntPtr.Zero, wr.Left, wr.Top, w - 1, h, SWP_NOZORDER | SWP_NOACTIVATE);
                        SetWindowPos(apw.Hwnd, zAfter, wr.Left, wr.Top, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                        RedrawWindow(apw.Hwnd, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN | RDW_UPDATENOW);
                    }
                }
                Padding before = apw.Insets;
                ApplyCleanClipRegion(apw);
                if (apw.Insets != before)
                {
                    PlaceVisible(apw, _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM, ToScreenRect(MonitorLayout.Current(), apw.Config),
                        GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64());
                }
            };
            t.Start();
        }

        private void ApplyCleanClipRegion(ActivePinnedWindow apw)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            RECT wr;
            if (!GetWindowRect(apw.Hwnd, out wr)) return;
            int outerW = wr.Right - wr.Left;
            int outerH = wr.Bottom - wr.Top;
            if (outerW < 60 || outerH < 60) return;

            int clipLeft = 0;
            int clipTop = 0;
            int clipRight = outerW;
            int clipBottom = outerH;
            int clientTop = 0;

            RECT cr;
            POINT clientOrigin = new POINT();
            if (GetClientRect(apw.Hwnd, out cr) && ClientToScreen(apw.Hwnd, ref clientOrigin))
            {
                int cl = clientOrigin.X - wr.Left;
                int ct = clientOrigin.Y - wr.Top;
                int crx = cl + (cr.Right - cr.Left);
                int cby = ct + (cr.Bottom - cr.Top);
                if (cl >= 0 && cl <= 40) clipLeft = Math.Max(clipLeft, cl);
                if (ct >= 0 && ct <= 60)
                {
                    clientTop = ct;
                    clipTop = Math.Max(clipTop, ct);
                }
                if (crx > clipLeft + 60 && crx <= outerW) clipRight = Math.Min(clipRight, crx);
                if (cby > clipTop + 60 && cby <= outerH) clipBottom = Math.Min(clipBottom, cby);
            }

            int clientW = Math.Max(1, clipRight - clipLeft);
            int clientH = Math.Max(1, clipBottom - clientTop);
            int bestArea = 0;
            RECT bestChild = new RECT();
            EnumChildWindows(apw.Hwnd, delegate(IntPtr chWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(chWnd)) return true;
                string chCls = GetWindowClass(chWnd);
                if (chCls.Equals("Intermediate D3D Window", StringComparison.OrdinalIgnoreCase)) return true;
                RECT cwr;
                if (GetWindowRect(chWnd, out cwr))
                {
                    int chw = cwr.Right - cwr.Left;
                    int chh = cwr.Bottom - cwr.Top;
                    if (chw > outerW + 4 || chh > outerH + 4) return true;
                    if (chw >= (clientW * 60) / 100 && chh >= (clientH * 60) / 100)
                    {
                        int area = chw * chh;
                        if (area > bestArea)
                        {
                            bestArea = area;
                            bestChild = cwr;
                        }
                    }
                }
                return true;
            }, IntPtr.Zero);

            if (bestArea > 0)
            {
                int cLeft = bestChild.Left - wr.Left;
                int cRight = bestChild.Right - wr.Left;
                int cBottom = bestChild.Bottom - wr.Top;
                if (cLeft > clipLeft && (cLeft - clipLeft) <= 40) clipLeft = cLeft;
                if (cRight < clipRight && (clipRight - cRight) <= 64) clipRight = cRight;
                if (cBottom < clipBottom && (clipBottom - cBottom) <= 64) clipBottom = cBottom;
            }

            if (apw.Config != null && string.Equals(apw.Config.ProcessName, "Antigravity", StringComparison.OrdinalIgnoreCase))
            {
                double dpiScale = 1.0;
                try
                {
                    uint dpi = GetDpiForWindow(apw.Hwnd);
                    if (dpi >= 96) dpiScale = dpi / 96.0;
                }
                catch { }
                int pad = (int)Math.Round(8 * dpiScale);
                clipLeft += pad;
                clipTop += pad;
                clipRight -= pad;
                clipBottom -= pad;
            }

            if (clipRight - clipLeft < 60) { clipLeft = 0; clipRight = outerW; }
            if (clipBottom - clipTop < 60) { clipTop = 0; clipBottom = outerH; }

            apw.Insets = new Padding(clipLeft, clipTop, outerW - clipRight, outerH - clipBottom);
            apw.LastClipRect = Rectangle.FromLTRB(wr.Left, wr.Top, wr.Right, wr.Bottom);

            IntPtr hRgn = CreateRoundRectRgn(clipLeft, clipTop, clipRight + 1, clipBottom + 1, 32, 32);
            if (hRgn != IntPtr.Zero)
            {
                if (SetWindowRgn(apw.Hwnd, hRgn, true) == 0)
                {
                    DeleteObject(hRgn);
                }
            }

            if (apw.Pid > 0)
            {
                string targetTitle = apw.Config != null ? (apw.Config.Title ?? "") : "";
                EnumWindows(delegate(IntPtr sibHwnd, IntPtr lParam)
                {
                    if (sibHwnd == apw.Hwnd || !IsWindowVisible(sibHwnd)) return true;
                    uint sibPid;
                    GetWindowThreadProcessId(sibHwnd, out sibPid);
                    if ((int)sibPid != apw.Pid) return true;
                    string sibCls = GetWindowClass(sibHwnd);
                    if (!sibCls.Equals("Chrome_WidgetWin_1", StringComparison.OrdinalIgnoreCase) &&
                        !sibCls.Equals("Chrome_WidgetWin_0", StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                    string sibTitle = GetWindowTitleText(sibHwnd);
                    if (!string.IsNullOrEmpty(sibTitle) &&
                        !string.Equals(sibTitle, targetTitle, StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                    RECT sr;
                    if (!GetWindowRect(sibHwnd, out sr)) return true;
                    if (Math.Abs(sr.Left - wr.Left) <= 24 && Math.Abs(sr.Top - wr.Top) <= 24 &&
                        Math.Abs(sr.Right - wr.Right) <= 24 && Math.Abs(sr.Bottom - wr.Bottom) <= 24)
                    {
                        int sl = (wr.Left + clipLeft) - sr.Left;
                        int st = (wr.Top + clipTop) - sr.Top;
                        int sright = (wr.Left + clipRight) - sr.Left;
                        int sbottom = (wr.Top + clipBottom) - sr.Top;
                        if (sright - sl >= 60 && sbottom - st >= 60)
                        {
                            IntPtr sibRgn = CreateRoundRectRgn(sl, st, sright + 1, sbottom + 1, 32, 32);
                            if (sibRgn != IntPtr.Zero)
                            {
                                if (SetWindowRgn(sibHwnd, sibRgn, true) == 0)
                                {
                                    DeleteObject(sibRgn);
                                }
                                else
                                {
                                    apw.ClippedSiblings.Add(sibHwnd);
                                }
                            }
                        }
                    }
                    return true;
                }, IntPtr.Zero);
            }

            SyncContourForPinned(apw, new Rectangle(wr.Left + clipLeft, wr.Top + clipTop, clipRight - clipLeft, clipBottom - clipTop));
        }

        private static void DisposeContour(ActivePinnedWindow apw)
        {
            if (apw == null || apw.Contour == null) return;
            try
            {
                if (!apw.Contour.IsDisposed)
                {
                    apw.Contour.HideOverlay();
                    apw.Contour.Dispose();
                }
            }
            catch { }
            apw.Contour = null;
        }

        private void SyncContourForPinned(ActivePinnedWindow apw, Rectangle visibleScreenRect)
        {
            bool usesMaterial = apw != null && apw.OrigBackdropType > DWMSBT_NONE;
            if (_disposed || (_inAdjustMode && !usesMaterial) || apw == null || !IsWindow(apw.Hwnd) || !IsWindowVisible(apw.Hwnd) || IsIconic(apw.Hwnd))
            {
                if (apw != null && apw.Contour != null) apw.Contour.HideOverlay();
                return;
            }

            if (apw.Contour == null || apw.Contour.IsDisposed)
            {
                apw.Contour = new PinnedContourOverlay(!usesMaterial ? Color.Empty : apw.OrigDarkMode != 0 ? Color.FromArgb(32, 32, 32) : Color.FromArgb(243, 243, 243));
            }
            apw.Contour.UpdateContour(visibleScreenRect);
            if (_inAdjustMode)
            {
                SetWindowPos(apw.Contour.Handle, apw.Hwnd, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                return;
            }
            PushToDesktopBottom(apw);
        }

        internal IntPtr GetContourHandleForTest(string id)
        {
            ActivePinnedWindow apw;
            if (string.IsNullOrEmpty(id) || !_active.TryGetValue(id, out apw) || apw.Contour == null || apw.Contour.IsDisposed || !apw.Contour.IsHandleCreated)
            {
                return IntPtr.Zero;
            }
            return apw.Contour.Handle;
        }

        private void ApplyTaskbarVisibility(ActivePinnedWindow apw, bool hide)
        {
            IntPtr hwnd = apw.Hwnd;
            long curEx = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
            long nextEx;
            if (hide)
            {
                nextEx = (curEx | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
            }
            else
            {
                nextEx = (curEx & ~WS_EX_TOOLWINDOW) | (apw.OrigExStyle & (WS_EX_TOOLWINDOW | WS_EX_APPWINDOW));
            }
            if (nextEx == curEx) return;

            ShowWindow(hwnd, SW_HIDE);
            SetWindowLongPtr64(hwnd, GWL_EXSTYLE, new IntPtr(nextEx));
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            SetWindowPos(hwnd, zAfter, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        }

        private void RestoreOriginalWindowState(ActivePinnedWindow apw, bool minimize)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            IntPtr hwnd = apw.Hwnd;
            long safeStyle = apw.OrigStyle & ~WS_MINIMIZE;
            long curEx = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
            bool needTaskbarRefresh = (curEx & WS_EX_TOOLWINDOW) != (apw.OrigExStyle & WS_EX_TOOLWINDOW);
            if (needTaskbarRefresh) ShowWindow(hwnd, SW_HIDE);

            SetWindowRgn(hwnd, IntPtr.Zero, true);
            try
            {
                int defPolicy = DWMNCRP_USEWINDOWSTYLE;
                DwmSetWindowAttribute(hwnd, DWMWA_NCRENDERING_POLICY, ref defPolicy, sizeof(int));
                int origBackdrop = apw.OrigBackdropType;
                DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, ref origBackdrop, sizeof(int));
                int origDark = apw.OrigDarkMode;
                DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref origDark, sizeof(int));
                int defBorder = DWMWA_COLOR_DEFAULT;
                DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref defBorder, sizeof(int));
                int defCorner = DWMWCP_DEFAULT;
                DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref defCorner, sizeof(int));
            }
            catch { }
            foreach (IntPtr sib in apw.ClippedSiblings)
            {
                if (IsWindow(sib)) SetWindowRgn(sib, IntPtr.Zero, true);
            }
            apw.ClippedSiblings.Clear();

            SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(safeStyle));
            SetWindowLongPtr64(hwnd, GWL_EXSTYLE, new IntPtr(apw.OrigExStyle));

            IntPtr zAfter = apw.OrigTopMost ? HWND_TOPMOST : HWND_NOTOPMOST;
            Rectangle r = apw.OrigRect;
            if (r.X <= -16000 || r.Width < 120 || r.Height < 80)
            {
                r = new Rectangle(120, 120, 800, 560);
            }

            if (minimize)
            {
                WINDOWPLACEMENT wp = new WINDOWPLACEMENT();
                wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                if (GetWindowPlacement(hwnd, ref wp))
                {
                    wp.rcNormalPosition = new RECT { Left = r.Left, Top = r.Top, Right = r.Right, Bottom = r.Bottom };
                    wp.showCmd = SW_SHOWMINNOACTIVE;
                    SetWindowPlacement(hwnd, ref wp);
                }
                SetWindowPos(hwnd, zAfter, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
                ShowWindowAsync(hwnd, SW_MINIMIZE);
                PostMessage(hwnd, WM_SYSCOMMAND, new IntPtr(SC_MINIMIZE), IntPtr.Zero);
                return;
            }

            if (needTaskbarRefresh) ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            SetWindowPos(hwnd, zAfter, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        }

        private static void CaptureOrigDwmAttributes(ActivePinnedWindow apw)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            try
            {
                int origBackdrop = 0;
                DwmGetWindowAttribute(apw.Hwnd, DWMWA_SYSTEMBACKDROP_TYPE, out origBackdrop, sizeof(int));
                apw.OrigBackdropType = origBackdrop;
                int origDark = 0;
                DwmGetWindowAttribute(apw.Hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, out origDark, sizeof(int));
                apw.OrigDarkMode = origDark;
            }
            catch { }
        }

        private static void ApplyFramelessDwmAttributes(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return;
            try
            {
                int ncrp = DWMNCRP_DISABLED;
                DwmSetWindowAttribute(hwnd, DWMWA_NCRENDERING_POLICY, ref ncrp, sizeof(int));
                int noBackdrop = DWMSBT_NONE;
                DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, ref noBackdrop, sizeof(int));
                int dark = 1;
                DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
                int noBorder = DWMWA_COLOR_NONE;
                DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref noBorder, sizeof(int));
                // Windows 11 corner rounding also draws a ring and shadow around the outer window size.
                int noRound = DWMWCP_DONOTROUND;
                DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref noRound, sizeof(int));
            }
            catch { }
        }

        private void PushToDesktopBottom(ActivePinnedWindow apw)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            if (apw.Contour != null && !apw.Contour.IsDisposed && apw.Contour.IsHandleCreated && !_inAdjustMode)
            {
                // A solid background belongs behind the app, a plain outline on top of it.
                if (apw.Contour.Fill != Color.Empty) SetWindowPos(apw.Hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                SetWindowPos(apw.Contour.Handle, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                if (apw.Contour.Fill == Color.Empty) SetWindowPos(apw.Hwnd, apw.Contour.Handle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
            else
            {
                SetWindowPos(apw.Hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
        }
    }
}
