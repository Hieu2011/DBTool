using System.Text.Json;
using DbStudio.Host.Services;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DbStudio.Host;

internal sealed class MainForm : Form
{
    private readonly WebView2 _objWeb = new() { Dock = DockStyle.Fill };
    private bool _boolTabsSaved;

    public MainForm(string strUrl, string? strToken, bool boolDev, ExportTargets objExportTargets, SqlFiles objSqlFiles,
        SettingsStore objSettings, UpdateService objUpdates)
    {
        objUpdates.Attach(this);
        objExportTargets.Attach(this);
        objSqlFiles.Attach(this);
        // The version sits in the title bar: which build is this, at a glance.
        var strVersion = $" v{UpdateService.CurrentVersion}";
        Text = (boolDev ? "DbStudio (dev)" : "DbStudio") + strVersion;
        Width = 1440;
        Height = 900;
        StartPosition = FormStartPosition.CenterScreen;
        // The exe's own icon (ApplicationIcon); the default one stays if it cannot be read.
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        RestorePlacement(objSettings.Window);
        FormClosing += async (_, objArgs) =>
        {
            // First the UI saves its open tabs (a blocking request in the page), then the window really closes.
            if (!_boolTabsSaved && _objWeb.CoreWebView2 is { } objPage)
            {
                _boolTabsSaved = true;
                objArgs.Cancel = true;
                try { await Task.WhenAny(objPage.ExecuteScriptAsync("window.__dbstudioSaveTabs && window.__dbstudioSaveTabs()"), Task.Delay(2000)); }
                catch (Exception) { /* the page is gone: nothing to save */ }
                Close();
                return;
            }

            // Minimized or maximized: RestoreBounds is the normal window.
            var objBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            objSettings.Window = new WindowPlacement(objBounds.X, objBounds.Y, objBounds.Width, objBounds.Height,
                WindowState == FormWindowState.Maximized);
        };
        Controls.Add(_objWeb);

        Load += async (_, _) =>
        {
            try
            {
                // Keep the browser profile out of the exe folder (it may be read-only).
                var strDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DbStudio", "WebView2");
                // GPU off: the GPU process alone held 85-175 MB; the page draws fine on the CPU.
                var objOptions = new CoreWebView2EnvironmentOptions("--disable-gpu");
                var objEnv = await CoreWebView2Environment.CreateAsync(null, strDataDir, objOptions);
                await _objWeb.EnsureCoreWebView2Async(objEnv);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                MessageBox.Show(
                    "Microsoft Edge WebView2 Runtime is missing.\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703",
                    "DbStudio", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
                return;
            }

            var objCore = _objWeb.CoreWebView2;
            objCore.Settings.IsStatusBarEnabled = false;
            objCore.Settings.AreDevToolsEnabled = boolDev;
            objCore.Settings.AreDefaultContextMenusEnabled = boolDev;
            // Frees Ctrl+R, Ctrl+P, F5... for the app itself. Ctrl+C/V/Z still work.
            objCore.Settings.AreBrowserAcceleratorKeysEnabled = boolDev;
            // confirm() / alert() of the UI: the browser's own box is titled with the loopback address.
            objCore.Settings.AreDefaultScriptDialogsEnabled = false;
            objCore.ScriptDialogOpening += (_, objArgs) =>
            {
                var objDeferral = objArgs.GetDeferral();
                // Modal: must not run inside the WebView2 event itself.
                BeginInvoke(() =>
                {
                    try
                    {
                        switch (objArgs.Kind)
                        {
                            case CoreWebView2ScriptDialogKind.Confirm:
                                if (MessageDialog.Show(this, objArgs.Message, true)) objArgs.Accept();
                                break;
                            case CoreWebView2ScriptDialogKind.Alert:
                                MessageDialog.Show(this, objArgs.Message, false);
                                break;
                            case CoreWebView2ScriptDialogKind.Beforeunload:
                                objArgs.Accept();
                                break;
                            // prompt() is not used by the UI: it stays dismissed.
                        }
                    }
                    finally
                    {
                        objDeferral.Complete();
                        // The closed dialog hands focus to the form, not to the page: without this the keyboard is dead in the UI.
                        Activate();
                        _objWeb.Focus();
                    }
                });
            };
            objCore.NewWindowRequested += (_, objArgs) => objArgs.Handled = true;

            // Look of the app (View menu). Zoom is the browser's own, driven by the page so it can be remembered.
            objCore.Settings.IsZoomControlEnabled = false;
            var dicUi = objSettings.GetUi();
            if (dicUi.TryGetValue("zoom", out var objZoom) && objZoom.ValueKind == JsonValueKind.Number) SetZoom(objZoom.GetDouble());
            // The saved choices reach the page before its first paint: no flash of the default theme.
            var dicLook = dicUi.Where(objPair => objPair.Key is "theme" or "zoom" or "uiFont" or "codeFont")
                .ToDictionary(objPair => objPair.Key, objPair => objPair.Value);
            await objCore.AddScriptToExecuteOnDocumentCreatedAsync($"window.__dbstudioUi = {JsonSerializer.Serialize(dicLook)};");
            objCore.WebMessageReceived += (_, objArgs) =>
            {
                try
                {
                    using var objDoc = JsonDocument.Parse(objArgs.WebMessageAsJson);
                    var objMessage = objDoc.RootElement;
                    if (objMessage.ValueKind != JsonValueKind.Object || !objMessage.TryGetProperty("type", out var objType)) return;
                    switch (objType.GetString())
                    {
                        case "zoom":
                            SetZoom(objMessage.GetProperty("value").GetDouble());
                            break;
                        case "theme":
                            Color Read(string strName) => ColorTranslator.FromHtml(objMessage.GetProperty(strName).GetString()!);
                            MessageDialog.Theme = new MessageDialog.Palette(objMessage.GetProperty("dark").GetBoolean(),
                                Read("panel"), Read("bg"), Read("line"), Read("fg"), Read("accent"), Read("accentFg"), Read("hover"));
                            break;
                    }
                }
                catch (Exception) { /* a malformed message changes nothing */ }
            };
            objCore.DocumentTitleChanged += (_, _) => Text = objCore.DocumentTitle + strVersion;
            // File > Exit in the UI calls window.close().
            objCore.WindowCloseRequested += (_, _) => Close();

            // Files the UI builds itself (grid export, diagram picture): ask where to save instead of dropping them in Downloads.
            objCore.DownloadStarting += (_, objArgs) =>
            {
                var objDeferral = objArgs.GetDeferral();
                objArgs.Handled = true; // no browser download bubble
                // The dialog is modal: it must not run inside the WebView2 event itself.
                BeginInvoke(() =>
                {
                    try
                    {
                        var strExtension = Path.GetExtension(objArgs.ResultFilePath);
                        using var objDialog = new SaveFileDialog
                        {
                            Title = "Save file",
                            FileName = Path.GetFileName(objArgs.ResultFilePath),
                            InitialDirectory = Path.GetDirectoryName(objArgs.ResultFilePath),
                            Filter = strExtension.Length > 1 ? $"{strExtension[1..].ToUpperInvariant()} file|*{strExtension}|All files|*.*" : "All files|*.*",
                            DefaultExt = strExtension.TrimStart('.'),
                            AddExtension = true,
                            OverwritePrompt = true,
                        };
                        if (objDialog.ShowDialog(this) == DialogResult.OK) objArgs.ResultFilePath = objDialog.FileName;
                        else objArgs.Cancel = true;
                    }
                    finally
                    {
                        objDeferral.Complete();
                    }
                });
            };

            if (strToken is not null)
                await objCore.AddScriptToExecuteOnDocumentCreatedAsync($"window.__DBSTUDIO_TOKEN__ = '{strToken}';");

            _objWeb.Source = new Uri(strUrl);
        };
    }

    /// <summary>Puts the window back where it was closed, unless that place is no longer on a screen.</summary>
    private void SetZoom(double decZoom)
    {
        if (double.IsFinite(decZoom)) _objWeb.ZoomFactor = Math.Clamp(decZoom, 0.5, 2);
    }

    private void RestorePlacement(WindowPlacement? objPlacement)
    {
        if (objPlacement is null || objPlacement.Width < 400 || objPlacement.Height < 300) return;
        var objBounds = new Rectangle(objPlacement.X, objPlacement.Y, objPlacement.Width, objPlacement.Height);
        // Enough of the title bar must be reachable (a monitor may have been unplugged).
        var objTitle = new Rectangle(objBounds.X, objBounds.Y, objBounds.Width, 40);
        var boolVisible = Screen.AllScreens.Any(objScreen =>
        {
            var objShown = Rectangle.Intersect(objScreen.WorkingArea, objTitle);
            return objShown.Width >= 120 && objShown.Height >= 20;
        });
        if (!boolVisible) return;

        StartPosition = FormStartPosition.Manual;
        Bounds = objBounds;
        if (objPlacement.Maximized) WindowState = FormWindowState.Maximized;
    }
}
