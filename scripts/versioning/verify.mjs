import { findVersionDrift } from "./metadata.mjs";

const { rootVersion, errors } = await findVersionDrift(process.cwd());

if (errors.length > 0) {
  console.error(`版本元数据漂移：\n- ${errors.join("\n- ")}`);
  process.exit(1);
}

console.log(`版本元数据一致：orch4matt@${rootVersion}`);
