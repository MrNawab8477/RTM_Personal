namespace RentEase.Mobile;

public partial class MainPage : ContentPage
{
	public MainPage()
	{
		InitializeComponent();
		ServerUrlEntry.Text = Preferences.Get(AppSettings.ServerUrlPreference, AppSettings.DefaultServerUrl);
		LoadApplication();
	}

	private void LoadApplication()
	{
		var configuredUrl = Preferences.Get(AppSettings.ServerUrlPreference, string.Empty);
		var baseUrl = string.IsNullOrWhiteSpace(configuredUrl)
			? AppSettings.DefaultServerUrl
			: configuredUrl.TrimEnd('/');

		ErrorPanel.IsVisible = false;
		LoadingIndicator.IsVisible = true;
		LoadingIndicator.IsRunning = true;
		AppWebView.Source = new UrlWebViewSource { Url = baseUrl };
	}

	private void OnNavigating(object? sender, WebNavigatingEventArgs e)
	{
		ErrorPanel.IsVisible = false;
		LoadingIndicator.IsVisible = true;
		LoadingIndicator.IsRunning = true;
	}

	private void OnNavigated(object? sender, WebNavigatedEventArgs e)
	{
		LoadingIndicator.IsRunning = false;
		LoadingIndicator.IsVisible = false;

		if (e.Result is WebNavigationResult.Success)
		{
			ErrorPanel.IsVisible = false;
			return;
		}

		ErrorMessage.Text = "Make sure the RentEase server is running and this device can reach it.";
		ErrorPanel.IsVisible = true;
	}

	private void OnRetryClicked(object? sender, EventArgs e)
	{
		var serverUrl = ServerUrlEntry.Text?.Trim();
		if (!string.IsNullOrWhiteSpace(serverUrl))
		{
			if (!Uri.TryCreate(serverUrl, UriKind.Absolute, out var uri) ||
				(uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
			{
				ErrorMessage.Text = "Enter a valid http:// or https:// server address.";
				return;
			}

			Preferences.Set(AppSettings.ServerUrlPreference, uri.AbsoluteUri.TrimEnd('/'));
		}

		LoadApplication();
	}

	protected override bool OnBackButtonPressed()
	{
		if (AppWebView.CanGoBack)
		{
			AppWebView.GoBack();
			return true;
		}

		return base.OnBackButtonPressed();
	}
}
