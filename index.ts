import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { MongoClient, ObjectId } from "mongodb";
import "dotenv/config";
import cors from "cors";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { fromNodeHeaders } from "better-auth/node";

const app: Express = express();
const port: number = 8000;

const clientOrigin = new URL(process.env.BETTER_AUTH_URL as string).origin;
app.use(cors({ origin: clientOrigin, credentials: true }));

app.use(express.json({ limit: "13mb" }));

const client = new MongoClient(process.env.MONGODB_URI as string);

export async function connectToMongoDB() {
  await client.connect();
  return client;
}

connectToMongoDB();
const db = client.db("PizzaHub");
const pizzaCollecton = db.collection("PizzaHub");

const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL as string,
  secret: process.env.BETTER_AUTH_SECRET as string,
  emailAndPassword: { enabled: true },
  user: {
    additionalFields: {
      role: {
        type: ["Customer", "Vendor"],
        input: true,
      },
    },
  },
  database: mongodbAdapter(db, { client }),
});

async function requireVendor(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });

  if (!session?.user) {
    res.status(401).json({ error: "Please sign in first." });
    return;
  }

  if (String(session.user.role ?? "").toLowerCase() !== "vendor") {
    res.status(403).json({ error: "A vendor account is required." });
    return;
  }

  res.locals.userId = session.user.id;
  next();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickPizzaFields(input: Record<string, unknown>) {
  const allowedFields = [
    "name",
    "category",
    "price",
    "pizzeria",
    "location",
    "description",
    "toppings",
    "image",
    "images",
  ];

  return Object.fromEntries(
    Object.entries(input).filter(([key]) => allowedFields.includes(key)),
  );
}

async function requirePizzaOwner(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!ObjectId.isValid(req.params.id)) {
    res.status(400).json({ error: "Invalid menu item id." });
    return;
  }

  const pizza = await pizzaCollecton.findOne(
    { _id: new ObjectId(req.params.id) },
    { projection: { ownerId: 1 } },
  );

  if (!pizza) {
    res.status(404).json({ error: "Menu item not found." });
    return;
  }

  if (pizza.ownerId !== res.locals.userId) {
    res.status(403).json({ error: "You can only manage your own menu items." });
    return;
  }

  next();
}

app.post("/add-pizza", requireVendor, async (req, res) => {
  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Send the pizza details as JSON." });
    return;
  }

  const result = await pizzaCollecton.insertOne({
    ...pickPizzaFields(req.body),
    ownerId: res.locals.userId,
  });
  res.send(result);
});

app.get("/browse-menu", async (req: Request, res: Response) => {
  const result = await pizzaCollecton
    .find({}, { projection: { ownerId: 0 } })
    .toArray();
  res.send(result);
});

app.get("/browse-menu/:id", async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    res.status(400).json({ error: "Invalid menu item id." });
    return;
  }
  const result = await pizzaCollecton.findOne(
    { _id: new ObjectId(id) },
    { projection: { ownerId: 0 } },
  );
  res.send(result);
});

app.put("/browse-menu/:id", requireVendor, requirePizzaOwner, async (req, res) => {
  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Send the pizza details as JSON." });
    return;
  }

  const { id } = req.params;
  const updates = pickPizzaFields(req.body);
  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "Send at least one menu item change." });
    return;
  }

  const result = await pizzaCollecton.findOneAndUpdate(
    { _id: new ObjectId(id), ownerId: res.locals.userId },
    { $set: updates },
    { returnDocument: "after" },
  );
  if (!result) {
    res.status(404).json({ error: "Menu item not found." });
    return;
  }
  res.send(result);
});

// Delete a menu item.
app.delete(
  "/browse-menu/:id",
  requireVendor,
  requirePizzaOwner,
  async (req, res) => {
  const { id } = req.params;
  const result = await pizzaCollecton.findOneAndDelete({
    _id: new ObjectId(id),
    ownerId: res.locals.userId,
  });
  if (!result) {
    res.status(404).json({ error: "Menu item not found." });
    return;
  }
  res.send(result);
  },
);

app.get("/", (req: Request, res: Response) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})
