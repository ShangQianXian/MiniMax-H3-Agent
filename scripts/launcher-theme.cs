// Native controls styled to match apps/web/src/styles/index.css.
// Keep standard Button/CheckBox behavior for keyboard and accessibility support.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace H3Launcher {
    public static class Theme {
        public static readonly Color Background = ColorTranslator.FromHtml("#191919");
        public static readonly Color Surface = ColorTranslator.FromHtml("#202020");
        public static readonly Color Border = ColorTranslator.FromHtml("#303030");
        public static readonly Color Text = ColorTranslator.FromHtml("#f2f2f2");
        public static readonly Color Muted = ColorTranslator.FromHtml("#a6a6a6");
        public static readonly Color Accent = ColorTranslator.FromHtml("#c7baf3");
        public static readonly Color Primary = ColorTranslator.FromHtml("#e9e6ef");

        public static GraphicsPath Rounded(RectangleF bounds, float radius) {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Min(radius * 2, Math.Min(bounds.Width, bounds.Height));
            path.AddArc(bounds.Left, bounds.Top, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Top, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.Left, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static void Wave(Graphics g, RectangleF bounds) {
            using (GraphicsPath shape = Rounded(bounds, bounds.Width / 4))
            using (SolidBrush fill = new SolidBrush(Accent)) { g.FillPath(fill, shape); }
            float scale = bounds.Width / 44f;
            using (Pen pen = new Pen(ColorTranslator.FromHtml("#28232e"), 1.8f * scale)) {
                pen.StartCap = pen.EndCap = LineCap.Round;
                // Same five strokes as the workspace's Icon.tsx wave symbol.
                float[] x = { 3, 7, 12, 17, 21 };
                float[] y1 = { 10, 6, 3, 7, 10 };
                float[] y2 = { 14, 18, 21, 17, 14 };
                for (int i = 0; i < x.Length; i++)
                    g.DrawLine(pen, bounds.X + (10 + x[i]) * scale, bounds.Y + (10 + y1[i]) * scale,
                        bounds.X + (10 + x[i]) * scale, bounds.Y + (10 + y2[i]) * scale);
            }
        }
    }

    public class LauncherForm : Form {
        [DllImport("user32.dll")] private static extern bool ReleaseCapture();
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr handle, int message, IntPtr wParam, IntPtr lParam);
        public LauncherForm() { DoubleBuffered = true; }
        public void DragWindow() {
            ReleaseCapture();
            SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero);
        }
        protected override void OnMouseDown(MouseEventArgs e) {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left && e.Y < 44 * DeviceDpi / 96f) DragWindow();
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            using (Pen pen = new Pen(Theme.Border)) e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
        }
    }

    public class BrandMark : Control {
        public BrandMark() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); TabStop = false; }
        protected override void OnPaint(PaintEventArgs e) {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Theme.Wave(e.Graphics, new RectangleF(0.5f, 0.5f, Width - 1, Height - 1));
        }
    }

    public class Surface : Panel {
        public Surface() { DoubleBuffered = true; BackColor = Theme.Surface; }
        protected override void OnPaintBackground(PaintEventArgs e) {
            e.Graphics.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath shape = Theme.Rounded(new RectangleF(0.5f, 0.5f, Width - 1, Height - 1), 18 * DeviceDpi / 96f))
            using (SolidBrush fill = new SolidBrush(BackColor))
            using (Pen border = new Pen(Theme.Border)) { e.Graphics.FillPath(fill, shape); e.Graphics.DrawPath(border, shape); }
        }
    }

    public class ActionButton : Button {
        public bool Primary { get; set; }
        public bool Quiet { get; set; }
        public string Glyph { get; set; }
        private bool hover;
        private bool pressed;
        public ActionButton() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            UseVisualStyleBackColor = false;
            Cursor = Cursors.Hand;
            ForeColor = Theme.Text;
            BackColor = Theme.Background;
        }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = pressed = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { pressed = true; Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { pressed = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics;
            float s = DeviceDpi / 96f;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill = Primary ? Theme.Primary : Color.FromArgb(36, 36, 36);
            Color foreground = Primary ? Color.FromArgb(34, 34, 34) : ForeColor;
            Color border = Primary ? Theme.Primary : Color.FromArgb(59, 59, 59);
            if (Quiet) { fill = Theme.Background; border = fill; foreground = Theme.Muted; }
            if (Enabled && hover) { fill = Primary ? Color.White : Color.FromArgb(48, 48, 48); border = fill; }
            if (Enabled && pressed) fill = Primary ? Theme.Accent : Color.FromArgb(59, 59, 59);
            if (!Enabled) { fill = Color.FromArgb(35, 35, 35); border = Theme.Border; foreground = Color.FromArgb(112, 112, 112); }
            if (Focused && ShowFocusCues) border = Theme.Accent;
            if (Enabled && hover && Glyph == "close") { fill = Color.FromArgb(100, 45, 58); foreground = Color.FromArgb(245, 165, 175); }
            using (GraphicsPath shape = Theme.Rounded(new RectangleF(1, 1, Width - 2, Height - 2), 10 * s))
            using (SolidBrush brush = new SolidBrush(fill))
            using (Pen pen = new Pen(border, Focused && ShowFocusCues ? 2 : 1)) { g.FillPath(brush, shape); g.DrawPath(pen, shape); }
            int textWidth = Text.Length == 0 ? 0 : TextRenderer.MeasureText(g, Text, Font, Size.Empty, TextFormatFlags.NoPadding).Width;
            int glyphWidth = String.IsNullOrEmpty(Glyph) ? 0 : (int)(16 * s);
            int gap = textWidth > 0 && glyphWidth > 0 ? (int)(8 * s) : 0;
            float x = (Width - textWidth - glyphWidth - gap) / 2f;
            if (glyphWidth > 0) {
                GraphicsState state = g.Save();
                g.TranslateTransform(x, (Height - 16 * s) / 2f); g.ScaleTransform(s, s);
                using (Pen pen = new Pen(foreground, 1.4f)) {
                    pen.StartCap = pen.EndCap = LineCap.Round; pen.LineJoin = LineJoin.Round;
                    switch (Glyph) {
                        case "play": g.DrawPolygon(pen, new PointF[] { new PointF(4, 2), new PointF(13, 8), new PointF(4, 14) }); break;
                        case "open": g.DrawRectangle(pen, 2, 3, 12, 10); g.DrawLine(pen, 2, 6, 14, 6); break;
                        case "stop": g.DrawRectangle(pen, 3, 3, 10, 10); break;
                        case "restart": g.DrawArc(pen, 2, 2, 12, 12, 35, 285); g.DrawLines(pen, new PointF[] { new PointF(9, 2), new PointF(14, 2), new PointF(14, 7) }); break;
                        case "logs": g.DrawRectangle(pen, 3, 1, 10, 14); g.DrawLine(pen, 6, 5, 10, 5); g.DrawLine(pen, 6, 8, 10, 8); g.DrawLine(pen, 6, 11, 10, 11); break;
                        case "minimize": g.DrawLine(pen, 3, 8, 13, 8); break;
                        case "close": g.DrawLine(pen, 4, 4, 12, 12); g.DrawLine(pen, 4, 12, 12, 4); break;
                    }
                }
                g.Restore(state);
            }
            if (textWidth > 0) TextRenderer.DrawText(g, Text, Font,
                new Rectangle((int)(x + glyphWidth + gap), 0, textWidth + 1, Height), foreground,
                TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        }
    }

    public class ModeSwitch : CheckBox {
        public ModeSwitch() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            AutoSize = false; Cursor = Cursors.Hand; ForeColor = Theme.Text;
        }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics; float s = DeviceDpi / 96f;
            g.Clear(Parent.BackColor); g.SmoothingMode = SmoothingMode.AntiAlias;
            RectangleF track = new RectangleF(1, (Height - 20 * s) / 2, 34 * s, 20 * s);
            using (GraphicsPath shape = Theme.Rounded(track, 10 * s))
            using (SolidBrush fill = new SolidBrush(Checked ? (Enabled ? Theme.Accent : Color.FromArgb(93, 86, 112)) : Color.FromArgb(59, 59, 59)))
            using (Pen border = new Pen(Focused && ShowFocusCues ? Theme.Accent : Theme.Border)) {
                g.FillPath(fill, shape); g.DrawPath(border, shape);
            }
            using (SolidBrush knob = new SolidBrush(Enabled ? Theme.Text : Theme.Muted))
                g.FillEllipse(knob, track.X + (Checked ? 17 : 3) * s, track.Y + 3 * s, 14 * s, 14 * s);
            TextRenderer.DrawText(g, Text, Font, new Rectangle((int)(47 * s), 0, Width - (int)(47 * s), Height),
                Enabled ? ForeColor : Theme.Muted, TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        }
    }
}
