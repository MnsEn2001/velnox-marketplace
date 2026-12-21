import type {ReactNode} from "react";
import "./portal.css";
export const metadata={title:"Velnox",description:"Velnox marketplace portal",robots:{index:false,follow:false}};
export default function RootLayout({children}:{children:ReactNode}) {
  return <html lang="th"><body>{children}</body></html>;
}
