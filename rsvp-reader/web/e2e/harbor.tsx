import { createRoot } from "react-dom/client";
import { Reader } from "../src/Reader";
import { defaults } from "../src/preferences";
import { ReaderSession } from "../src/session";
import { readCopy, readSnapshot } from "../src/books/copy";
import { copyView } from "../src/books/copyView";
import "../src/style.css";

const load = async (name: string) => new Uint8Array(await (await fetch("/fixture/" + name)).arrayBuffer());
const copy = await readCopy(await load("book.rsvp"), {
  bookId: "ec2274d8-405f-407c-9b2e-3d7eae68c145", bytes: 1486,
  sourceSha256: "07d1f16cbd484f871006520b101d8527f8ad7ca05bf55a10eb75e1c257987052",
  copySha256: "c366688eba0383bc966697f8951972ee471e4a5d2798ec359d4c98f517f35767",
});
const { book, initial } = copyView(copy, readSnapshot(await load("resolved.json"), copy));
createRoot(document.getElementById("root")!).render(<Reader session={new ReaderSession(book, defaults, initial)}
  preferences={defaults} change={() => {}} annotationScope="harbor" />);
