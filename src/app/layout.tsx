import type { Metadata, Viewport } from "next";
import { Archivo, Archivo_Narrow, Yeseva_One } from "next/font/google";
import "./globals.css";

const yeseva = Yeseva_One({ variable: "--font-yeseva", subsets: ["latin"], weight: "400" });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: ["400", "500"] });
const archivoNarrow = Archivo_Narrow({ variable: "--font-archivo-narrow", subsets: ["latin"], weight: "600" });

const description = "Live and historical output of a 3 kWp rooftop solar system in Maharashtra.";

export const metadata: Metadata = {
  title: { default: "Surya Dash", template: "%s | Surya Dash" },
  description,
  applicationName: "Surya Dash",
  keywords: ["rooftop solar", "solar dashboard", "Growatt", "Maharashtra", "Next.js"],
  // Stops iOS turning figures such as 13,445.3 into phone-number links.
  formatDetection: { telephone: false },
  openGraph: { type: "website", siteName: "Surya Dash", title: "Surya Dash", description, locale: "en_IN" },
  twitter: { card: "summary", title: "Surya Dash", description },
};

// The browser bar takes the page's paper colour (token color-paper; meta tags cannot read CSS variables).
export const viewport: Viewport = { themeColor: "oklch(94% 0.03 80)" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${yeseva.variable} ${archivo.variable} ${archivoNarrow.variable}`}>
      <body>{children}</body>
    </html>
  );
}
