// Interpreter for the observed, expression-only DIL subset. No page globals.
const binary = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "%": (a, b) => a % b,
  "**": (a, b) => a ** b,
  "===": (a, b) => a === b,
  "!==": (a, b) => a !== b,
  ">": (a, b) => a > b,
  "<": (a, b) => a < b,
  ">=": (a, b) => a >= b,
  "<=": (a, b) => a <= b,
};
const own = (o, k) => o != null && Object.hasOwn(o, k);
function member(value, key) {
  if (typeof key !== "string" && typeof key !== "number")
    throw Error("Invalid key");
  if (
    ["__proto__", "prototype", "constructor"].includes(key) ||
    typeof value === "function"
  )
    throw Error("Invalid property");
  if (own(value, key)) return value[key];
  if (Array.isArray(value) && key === "join")
    return (separator = ",") => {
      if (String(separator).length * value.length > 200000)
        throw Error("Join limit exceeded");
      return value.join(separator);
    };
  if (
    Array.isArray(value) &&
    [
      "map",
      "filter",
      "reduce",
      "slice",
      "some",
      "every",
      "concat",
      "indexOf",
      "findIndex",
    ].includes(key)
  )
    return value[key].bind(value);
  if (
    typeof value === "number" &&
    ["toFixed", "toLocaleString", "toPrecision", "toExponential"].includes(key)
  )
    return value[key].bind(value);
  if (
    typeof value === "string" &&
    ["toUpperCase", "toLowerCase", "slice"].includes(key)
  )
    return value[key].bind(value);
  if (typeof value === "string" && key === "padStart")
    return (n, pad) => value.padStart(Math.min(128, n), pad);
  throw Error("Unsupported property: " + key);
}
export function frame(program, state, set, host = {}, now = Date.now()) {
  let budget = 250000,
    interval = 0,
    dispatching = false;
  function eventOnly(fn) {
    return (...args) => {
      if (!dispatching) throw Error("Action outside event");
      return fn(...args);
    };
  }
  function handler(fn) {
    return (value) => {
      budget = 250000;
      dispatching = true;
      try {
        return fn(value);
      } catch (error) {
        if (!host.error) throw error;
        host.error();
      } finally {
        dispatching = false;
      }
    };
  }
  const scope = {
    Math: {
      max: Math.max,
      min: Math.min,
      abs: Math.abs,
      floor: Math.floor,
      exp: Math.exp,
      PI: Math.PI,
      sqrt: Math.sqrt,
      cos: Math.cos,
      sin: Math.sin,
      round: Math.round,
      log: Math.log,
      log2: Math.log2,
      log10: Math.log10,
      pow: Math.pow,
      tanh: Math.tanh,
      random: Math.random,
    },
    Array: {
      from: (obj, fn) => {
        if (!Number.isInteger(obj.length) || obj.length < 0 || obj.length > 512)
          throw Error("Invalid array length");
        return Array.from(obj, fn);
      },
    },
    Boolean,
    Infinity,
    Number,
    String,
    JSON: { stringify: JSON.stringify },
    Date: { now: () => Date.now() },
    GenUI: Object.fromEntries(
      ["copy", "openUrl", "issueNewTurn"]
        .filter((k) => typeof host[k] === "function")
        .map((k) => [k, eventOnly(host[k])]),
    ),
    DIL: {
      useNow: (active, delay) => {
        if (active) interval = Math.max(50, Number(delay) || 100);
        return now;
      },
    },
  };
  // Only local callback variables can be reassigned. State goes through setters.
  const locals = Symbol("locals");
  const returnValue = Symbol("return");
  function assign(env, id, value) {
    if (!env[locals]?.has(id)) throw Error("Expected a local variable");
    env[id] = value;
    return value;
  }
  // A short expression can double its result repeatedly. Account for shared
  // subtrees by expanded size, including values returned from callbacks.
  const sizes = new WeakMap();
  function size(v, depth = 0) {
    if (depth > 48) throw Error("Value nesting limit exceeded");
    let total = 1;
    if (typeof v === "string") total += v.length;
    if (v && typeof v === "object") {
      if (sizes.has(v)) return sizes.get(v);
      if (Array.isArray(v) && v.length > 2048)
        throw Error("Array limit exceeded");
      for (const key of Object.keys(v)) {
        total += 1 + size(v[key], depth + 1);
        if (total > 200000) throw Error("Value limit exceeded");
      }
      sizes.set(v, total);
    }
    if (total > 200000) throw Error("Value limit exceeded");
    return total;
  }
  function argumentsOf(args, e) {
    const values = [];
    for (const x of args) {
      if (x.type === "SpreadElement") {
        const a = e(x.argument);
        if (!Array.isArray(a) || a.length + values.length > 2048)
          throw Error("Invalid spread");
        values.push(...a);
      } else values.push(e(x));
      if (values.length > 2048) throw Error("Argument limit exceeded");
    }
    return values;
  }
  function read(n, env = scope) {
    const value = evaluate(n, env);
    if (typeof value === "object" || typeof value === "string") size(value);
    return value;
  }
  function evaluate(n, env) {
    if (--budget < 0) throw Error("Expression limit exceeded");
    const e = (x) => read(x, env);
    switch (n.type) {
      case "NullLiteral":
        return null;
      case "BooleanLiteral":
      case "StringLiteral":
      case "NumericLiteral":
        return n.value;
      case "Identifier":
        return member(env, n.name);
      case "ArrayExpression":
        return argumentsOf(n.elements, e);
      case "ObjectExpression":
        return Object.fromEntries(
          n.properties.map((p) => [p.key.name ?? p.key.value, e(p.value)]),
        );
      case "MemberExpression":
        return member(
          e(n.object),
          n.computed ? e(n.property) : n.property.name,
        );
      case "CallExpression": {
        if (
          n.callee.type === "MemberExpression" &&
          n.callee.property.name === "push"
        ) {
          const name = n.callee.object.name;
          if (
            !env[locals]?.has(name) ||
            !Array.isArray(env[name]) ||
            env[name].length >= 512
          )
            throw Error("Invalid local push");
          env[name] = env[name].concat(n.arguments.map(e));
          return env[name].length;
        }
        const fn = e(n.callee);
        if (typeof fn !== "function") throw Error("Unknown call");
        const args = argumentsOf(n.arguments, e);
        size(args);
        return fn(...args);
      }
      case "ArrowFunctionExpression":
        return (...args) => {
          const inner = {
            ...env,
            [locals]: new Set(),
            ...Object.fromEntries(n.params.map((p, i) => [p.name, args[i]])),
          };
          try {
            return read(n.body, inner);
          } catch (error) {
            if (error?.[returnValue]) return error.value;
            throw error;
          }
        };
      case "ReturnStatement":
        throw {
          [returnValue]: true,
          value: n.argument ? e(n.argument) : undefined,
        };
      case "VariableDeclaration":
        for (const d of n.declarations) {
          if (
            !env[locals] ||
            d.id.type !== "Identifier" ||
            ["__proto__", "constructor", "prototype"].includes(d.id.name)
          )
            throw Error("Invalid declaration");
          env[d.id.name] = d.init ? e(d.init) : undefined;
          if (n.kind === "let" || d.init?.type === "ArrayExpression")
            env[locals].add(d.id.name);
        }
        return;
      case "ForStatement":
        e(n.init);
        for (let count = 0; e(n.test); e(n.update)) {
          if (++count > 512) throw Error("Loop limit exceeded");
          e(n.body);
        }
        return;
      case "UpdateExpression":
        if (n.operator === "++")
          return assign(env, n.argument.name, e(n.argument) + 1);
        break;
      case "AssignmentExpression":
        if (n.operator === "=" && n.left.type === "Identifier")
          return assign(env, n.left.name, e(n.right));
        break;
      case "UnaryExpression":
        if (n.operator === "-") return -e(n.argument);
        if (n.operator === "!") return !e(n.argument);
        break;
      case "BinaryExpression":
        if (own(binary, n.operator))
          return binary[n.operator](e(n.left), e(n.right));
        break;
      case "LogicalExpression":
        if (n.operator === "&&") return e(n.left) && e(n.right);
        if (n.operator === "||") return e(n.left) || e(n.right);
        break;
      case "ConditionalExpression":
      case "IfStatement":
        return e(n.test)
          ? e(n.consequent)
          : n.alternate
            ? e(n.alternate)
            : null;
      case "BlockStatement":
        n.body.forEach(e);
        return;
      case "ExpressionStatement":
        return e(n.expression);
      case "TemplateLiteral":
        return n.quasis
          .map(
            (v, i) =>
              v.value.cooked +
              (n.expressions[i] ? String(e(n.expressions[i])) : ""),
          )
          .join("");
    }
    throw Error("Unsupported expression: " + n.type);
  }
  for (const {
    ids: [id, setter],
    value,
  } of program.defs) {
    if (
      [id, setter].some((name) =>
        ["__proto__", "prototype", "constructor"].includes(name),
      )
    )
      throw Error("Invalid declaration");
    if (setter) {
      if (
        value.type !== "CallExpression" ||
        value.callee.object?.name !== "DIL" ||
        value.callee.property?.name !== "useState"
      )
        throw Error("Unsupported state");
      const initial = read(value.arguments[0]);
      scope[id] = own(state, id) ? state[id] : initial;
      scope[setter] = eventOnly((next) => {
        if (typeof next !== "function") size(next);
        return set(id, next, initial);
      });
    } else scope[id] = read(value);
  }
  let output = 0,
    count = 0;
  function emit(value) {
    output += size(value);
    if (output > 2000000) throw Error("Output limit exceeded");
    return value;
  }
  function resolve(nodes, env = scope) {
    return nodes.flatMap((n) => {
      if (--budget < 0 || ++count > 16000)
        throw Error("Expansion limit exceeded");
      if (typeof n === "string") return emit(n);
      if (n.expr) return emit(String(read(n.expr, env) ?? ""));
      if (n.branches) {
        const b = n.branches.find((v) => !v.test || read(v.test, env));
        return b ? resolve(b.children, env) : [];
      }
      if (n.each) {
        const list = read(n.each, env);
        if (!Array.isArray(list) || list.length > 512)
          throw Error("Invalid loop");
        return list.flatMap((value, i) =>
          resolve(n.children, {
            ...env,
            [n.item]: value,
            ...(n.index ? { [n.index]: i } : {}),
          }),
        );
      }
      const props = Object.fromEntries(
        Object.entries(n.attrs).map(([k, v]) => [
          k,
          v.expr ? read(v.expr, env) : v,
        ]),
      );
      emit(props);
      if (n.raw) emit(n.raw);
      for (const key of ["onClick", "onChange"])
        if (typeof props[key] === "function") props[key] = handler(props[key]);
        else if (props[key] != null) throw Error("Invalid event handler");
      return [
        {
          name: n.name,
          props,
          children: resolve(n.children ?? [], env),
          raw: n.raw,
        },
      ];
    });
  }
  const nodes = resolve(program.nodes);
  return { nodes, interval };
}
