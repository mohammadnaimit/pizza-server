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
app.use(
  cors({
    origin(origin, callback) {
      callback(null, origin === clientOrigin ? clientOrigin : false);
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: "13mb" }));

const client = new MongoClient(process.env.MONGODB_URI as string);

export async function connectToMongoDB() {
  await client.connect();
  return client;
}

connectToMongoDB();
const db = client.db("PizzaHub");
const pizzaCollecton = db.collection("PizzaHub");
const orderCollection = db.collection("Orders");

const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL as string,
  secret: process.env.BETTER_AUTH_SECRET as string,
  trustedOrigins: [new URL(process.env.BETTER_AUTH_URL as string).origin],
  emailAndPassword: { enabled: true },
  user: {
    additionalFields: {
      role: {
        type: ["Customer", "Vendor"],
        input: true,
        required: false,
        defaultValue: "Customer",
      },
    },
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    },
  },
  database: mongodbAdapter(db, { client }),
});

async function requireUser(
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

  res.locals.userId = session.user.id;
  res.locals.userRole = String(session.user.role ?? "").toLowerCase();
  next();
}

function requireRole(role: "customer" | "vendor") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (res.locals.userRole !== role) {
      res.status(403).json({ error: `A ${role} account is required.` });
      return;
    }

    next();
  };
}

const requireCustomer = requireRole("customer");
const requireVendor = requireRole("vendor");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toObjectId(value: string | string[] | undefined) {
  return typeof value === "string" && ObjectId.isValid(value)
    ? new ObjectId(value)
    : null;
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
  const id = toObjectId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid menu item id." });
    return;
  }

  const pizza = await pizzaCollecton.findOne(
    { _id: id },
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

  res.locals.pizzaId = id;
  next();
}

app.post("/add-pizza", requireUser, requireVendor, async (req, res) => {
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
  const id = toObjectId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid menu item id." });
    return;
  }
  const result = await pizzaCollecton.findOne(
    { _id: id },
    { projection: { ownerId: 0 } },
  );
  res.send(result);
});

app.get("/my-pizzas", requireUser, requireVendor, async (_req, res) => {
  const result = await pizzaCollecton
    .find(
      { ownerId: res.locals.userId },
      { projection: { ownerId: 0 } },
    )
    .sort({ _id: -1 })
    .toArray();
  res.send(result);
});

app.put(
  "/browse-menu/:id",
  requireUser,
  requireVendor,
  requirePizzaOwner,
  async (req, res) => {
    if (!isRecord(req.body)) {
      res.status(400).json({ error: "Send the pizza details as JSON." });
      return;
    }

    const updates = pickPizzaFields(req.body);
    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "Send at least one menu item change." });
      return;
    }

    const result = await pizzaCollecton.findOneAndUpdate(
      { _id: res.locals.pizzaId, ownerId: res.locals.userId },
      { $set: updates },
      { returnDocument: "after" },
    );
    if (!result) {
      res.status(404).json({ error: "Menu item not found." });
      return;
    }
    res.send(result);
  },
);

// Delete a menu item.
app.delete(
  "/browse-menu/:id",
  requireUser,
  requireVendor,
  requirePizzaOwner,
  async (req, res) => {
    const result = await pizzaCollecton.findOneAndDelete({
      _id: res.locals.pizzaId,
      ownerId: res.locals.userId,
    });
    if (!result) {
      res.status(404).json({ error: "Menu item not found." });
      return;
    }
    res.send(result);
  },
);

app.post("/orders", requireUser, requireCustomer, async (req, res) => {
  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Send the order details as JSON." });
    return;
  }

  const pizzaId = toObjectId(
    typeof req.body.pizzaId === "string" ? req.body.pizzaId : undefined,
  );
  if (!pizzaId) {
    res.status(400).json({ error: "Choose a valid menu item." });
    return;
  }

  const pizza = await pizzaCollecton.findOne({ _id: pizzaId });
  if (!pizza) {
    res.status(404).json({ error: "Menu item not found." });
    return;
  }

  const deliveryDate = req.body.deliveryDate;
  const address =
    typeof req.body.address === "string" ? req.body.address.trim() : "";
  const instructions =
    typeof req.body.instructions === "string"
      ? req.body.instructions.trim()
      : "";

  if (
    typeof deliveryDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)
  ) {
    res.status(400).json({ error: "Choose a valid delivery date." });
    return;
  }

  const parsedDeliveryDate = new Date(`${deliveryDate}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedDeliveryDate.getTime()) ||
    parsedDeliveryDate.toISOString().slice(0, 10) !== deliveryDate ||
    deliveryDate < new Date().toISOString().slice(0, 10)
  ) {
    res.status(400).json({ error: "Choose a valid delivery date." });
    return;
  }

  if (address.length < 5) {
    res.status(400).json({ error: "Add your full delivery address." });
    return;
  }

  const order = {
    customerId: res.locals.userId,
    vendorId: typeof pizza.ownerId === "string" ? pizza.ownerId : null,
    pizzaName: String(pizza.name ?? "Pizza"),
    pizzeria: String(pizza.pizzeria ?? ""),
    image: Array.isArray(pizza.images)
      ? (pizza.images[0] ?? null)
      : (pizza.image ?? null),
    price: Number(pizza.price ?? 0),
    deliveryDate,
    address,
    instructions,
    status: "Pending",
    createdAt: new Date(),
  };
  const result = await orderCollection.insertOne(order);
  res.status(201).send({
    id: result.insertedId.toString(),
    pizzaName: order.pizzaName,
    price: order.price,
    deliveryDate: order.deliveryDate,
    status: order.status,
  });
});

app.patch("/orders/:id/status", requireUser, async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid order id." });
    return;
  }

  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Send an order status." });
    return;
  }

  let nextStatus: "Accepted" | "Rejected" | "Cancelled";
  let filter: {
    _id: ObjectId;
    status: "Pending";
    vendorId?: string;
    customerId?: string;
  };

  if (
    res.locals.userRole === "vendor" &&
    (req.body.status === "Accepted" || req.body.status === "Rejected")
  ) {
    nextStatus = req.body.status;
    filter = {
      _id: id,
      vendorId: res.locals.userId,
      status: "Pending",
    };
  } else if (
    res.locals.userRole === "customer" &&
    req.body.status === "Cancelled"
  ) {
    nextStatus = "Cancelled";
    filter = {
      _id: id,
      customerId: res.locals.userId,
      status: "Pending",
    };
  } else {
    res.status(403).json({ error: "You cannot change this order status." });
    return;
  }

  const result = await orderCollection.findOneAndUpdate(
    filter,
    { $set: { status: nextStatus, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!result) {
    res.status(409).json({ error: "Order not found or already updated." });
    return;
  }

  res.send({ id: result._id.toString(), status: result.status });
});

app.get("/orders", requireUser, async (_req, res) => {
  if (res.locals.userRole !== "customer" && res.locals.userRole !== "vendor") {
    res.status(403).json({ error: "A customer or vendor account is required." });
    return;
  }

  const ownerField =
    res.locals.userRole === "vendor" ? "vendorId" : "customerId";
  const result = await orderCollection
    .find(
      { [ownerField]: res.locals.userId },
      {
        projection: {
          customerId: 0,
          vendorId: 0,
        },
      },
    )
    .sort({ createdAt: -1 })
    .toArray();
  res.send(result);
});

app.get("/", (req: Request, res: Response) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})
