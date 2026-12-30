# RentEase Mobile

A .NET MAUI mobile shell for the RentEase Next.js application.

## Run locally

1. Start the web application:

   ```powershell
   npm run dev
   ```

2. Run the Android app. The default emulator URL is `http://10.0.2.2:3000`.

   ```powershell
   dotnet build .\RentEase.Mobile\RentEase.Mobile.csproj -f net10.0-android
   ```

3. Run the Windows app:

   ```powershell
   dotnet build .\RentEase.Mobile\RentEase.Mobile.csproj -f net10.0-windows10.0.19041.0
   dotnet run --project .\RentEase.Mobile\RentEase.Mobile.csproj -f net10.0-windows10.0.19041.0
   ```

## Configure a server

The app opens the server URL shown in the connection error screen. This can be a production HTTPS URL or a LAN address.

Examples:

- Android emulator: `http://10.0.2.2:3000`
- iOS simulator or Windows: `http://127.0.0.1:3000`
- Physical device on the same Wi-Fi network: `http://YOUR_COMPUTER_LAN_IP:3000`

For production, use an HTTPS server URL and update `NEXTAUTH_URL` and Google OAuth redirect settings to match that deployed domain.
