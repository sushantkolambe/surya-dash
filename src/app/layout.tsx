import type { Metadata } from "next";
import { Archivo, Archivo_Narrow, Yeseva_One } from "next/font/google";
import "./globals.css";

const yeseva = Yeseva_One({ variable: "--font-yeseva", subsets: ["latin"], weight: "400" });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: ["400", "500"] });
const archivoNarrow = Archivo_Narrow({ variable: "--font-archivo-narrow", subsets: ["latin"], weight: "600" });

export const metadata: Metadata = {
  title: "Surya Dash",
  description: "Live and historical output of a 3 kWp rooftop solar system in Maharashtra.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${yeseva.variable} ${archivo.variable} ${archivoNarrow.variable}`}>
      <body>{children}</body>
    </html>
  );
}
