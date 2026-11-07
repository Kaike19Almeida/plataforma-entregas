import "./globals.css";

export const metadata = {
  title: "Rota Conecta",
  description: "A Rota Conecta une estabelecimentos e entregadores da sua região.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Rota Conecta",
    statusBarStyle: "default",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
