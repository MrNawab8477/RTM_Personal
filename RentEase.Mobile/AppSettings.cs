namespace RentEase.Mobile;

public static class AppSettings
{
	public const string ServerUrlPreference = "rentease_server_url";

	public static string DefaultServerUrl =>
#if ANDROID
		"http://10.0.2.2:3000";
#else
		"http://127.0.0.1:3000";
#endif
}
