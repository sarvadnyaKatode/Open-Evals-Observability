import "./globals.css";

export const metadata = {
  title: "REA OEA",
  description: "Open AI observability and evaluation",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
