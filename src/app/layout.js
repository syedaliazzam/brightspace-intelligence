import localFont from "next/font/local";
import "./globals.css";

const cormorant = localFont({
  src: "./fonts/cormorant-garamond-latin.woff2",
  variable: "--font-cormorant",
  weight: "400 700",
  display: "swap",
});

const outfit = localFont({
  src: "./fonts/outfit-latin.woff2",
  variable: "--font-outfit",
  weight: "400 700",
  display: "swap",
});

const notoNaskh = localFont({
  src: "./fonts/noto-naskh-arabic.woff2",
  variable: "--font-noto-naskh",
  weight: "400 700",
  display: "swap",
});

export const metadata = {
  title: "Ash-Shajrah Learning Hub (ALH) | Online Learning for Values, Creativity & Confidence",
  description:
    "A fully online learning hub for children, parents, and educators — focused on early years learning, Montessori-inspired guidance, character, creativity, confidence, and leadership.",
  icons: {
    icon: "/favicon-32.png",
  },
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      dir="ltr"
      className={`${cormorant.variable} ${outfit.variable} ${notoNaskh.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className="font-body min-h-full flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
