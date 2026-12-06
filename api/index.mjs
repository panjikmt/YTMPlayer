import { handleRequest } from "../server/index.mjs";

export const config = {
  maxDuration: 30,
};

export default async function handler(req, res) {
  return handleRequest(req, res);
}
