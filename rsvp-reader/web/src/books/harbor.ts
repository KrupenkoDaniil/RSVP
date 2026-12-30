import archive from "../../../../Documentation/examples/harbor/after/book.rsvp?url";
import snapshot from "../../../../Documentation/examples/harbor/resolved.json?url";
import { readCopy, readSnapshot } from "./copy";
import { copyView } from "./copyView";

const load = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());

export async function harbor() {
  const copy = await readCopy(await load(archive), {
    bookId: "ec2274d8-405f-407c-9b2e-3d7eae68c145", bytes: 1486,
    sourceSha256: "07d1f16cbd484f871006520b101d8527f8ad7ca05bf55a10eb75e1c257987052",
    copySha256: "c366688eba0383bc966697f8951972ee471e4a5d2798ec359d4c98f517f35767",
  });
  return copyView(copy, readSnapshot(await load(snapshot), copy));
}
