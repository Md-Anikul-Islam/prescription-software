import { strict as assert } from "node:assert";
import { test } from "node:test";
import { SignalHub, topic, type SignalType } from "./signals";

const ear = () => {
  const heard: SignalType[] = [];
  return { heard, listener: (t: SignalType) => void heard.push(t) };
};

test("a signal reaches only its topics, and each device once", () => {
  const hub = new SignalHub();
  const a = ear();
  const b = ear();
  hub.listen([topic.chamber("1"), topic.user("d")], a.listener);
  hub.listen([topic.chamber("2")], b.listener);
  hub.publish([topic.chamber("1"), topic.user("d")], ["queue", "appointments"]);
  assert.deepEqual(a.heard, ["queue", "appointments"]);
  assert.deepEqual(b.heard, []);
});

test("servers hear each other but ignore their own message", () => {
  const one: SignalHub = new SignalHub((m) => [one, two].forEach((h) => h.receive(m)));
  const two: SignalHub = new SignalHub();
  const a = ear();
  const b = ear();
  one.listen([topic.all], a.listener);
  two.listen([topic.all], b.listener);
  one.publish([topic.all], ["org"]);
  assert.deepEqual(a.heard, ["org"]);
  assert.deepEqual(b.heard, ["org"]);
});

test("a closed device hears nothing, and bad messages are ignored", () => {
  const hub = new SignalHub();
  const a = ear();
  hub.listen([topic.all], a.listener)();
  hub.publish([topic.all], ["org"]);
  hub.receive("not json");
  hub.receive('{"topics":"all"}');
  assert.deepEqual(a.heard, []);
});
