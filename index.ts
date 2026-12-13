import express, { type Express, type Request, type Response } from "express";
import { MongoClient, ObjectId } from "mongodb";
import "dotenv/config";
import cors from "cors";

const app: Express = express();
const port: number = 8000;

app.use(cors());

app.use(express.json({ limit: "13mb" }));

const client = new MongoClient(process.env.MONGODB_URI as string);

export async function connectToMongoDB() {
  await client.connect();
  return client;
}

connectToMongoDB();
const db = client.db("PizzaHub");
const pizzaCollecton = db.collection("PizzaHub");
const MAX_IMAGE_COUNT = 5;
const MAX_IMAGE_LENGTH = 4_000_000;
const MAX_TOTAL_IMAGE_LENGTH = 12_000_000;

function readImageList(input: unknown): {
  present: boolean;
  images: string[];
  error?: string;
} {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { present: false, images: [], error: "Send the pizza details as JSON." };
  }

  const body = input as Record<string, unknown>;
  const hasImages = Object.hasOwn(body, "images");
  const hasImage = Object.hasOwn(body, "image");
  if (!hasImages && !hasImage) return { present: false, images: [] };

  const source = hasImages
    ? body.images
    : body.image == null
      ? []
      : [body.image];
  if (!Array.isArray(source) || source.length > MAX_IMAGE_COUNT) {
    return {
      present: true,
      images: [],
      error: `Add no more than ${MAX_IMAGE_COUNT} photos.`,
    };
  }

  let totalLength = 0;
  for (const image of source) {
    if (
      typeof image !== "string" ||
      (!image.startsWith("data:image/") && !/^https?:\/\//i.test(image)) ||
      image.length > MAX_IMAGE_LENGTH
    ) {
      return {
        present: true,
        images: [],
        error: "A photo is invalid or too large.",
      };
    }
    totalLength += image.length;
  }

  if (totalLength > MAX_TOTAL_IMAGE_LENGTH) {
    return {
      present: true,
      images: [],
      error: "The photos are too large to upload together.",
    };
  }

  return { present: true, images: source };
}

app.post("/add-pizza", async (req, res) => {
  const data = req.body ?? {};
  const imageList = readImageList(data);
  if (imageList.error) {
    res.status(400).json({ error: imageList.error });
    return;
  }

  const result = await pizzaCollecton.insertOne({
    ...data,
    image: imageList.images[0] ?? null,
    images: imageList.images,
  });
  res.send(result);
});

app.get("/browse-menu", async (req: Request, res: Response) => {
  const result = await pizzaCollecton.find().toArray();
  res.send(result);
});

app.get("/browse-menu/:id", async (req, res) => {
  const { id } = req.params;
  const result = await pizzaCollecton.findOne({ _id: new ObjectId(id) });
  res.send(result);
});

app.put("/browse-menu/:id", async (req, res) => {
  const { id } = req.params;
  const body = req.body ?? {};
  const imageList = readImageList(body);
  if (imageList.error) {
    res.status(400).json({ error: imageList.error });
    return;
  }
  const { _id, ...updates } = body;
  if (imageList.present) {
    updates.image = imageList.images[0] ?? null;
    updates.images = imageList.images;
  }

  const result = await pizzaCollecton.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: updates },
    { returnDocument: "after" },
  );
  res.send(result);
});

// Delete a menu item.
app.delete("/browse-menu/:id", async (req, res) => {
  const { id } = req.params;
  const result = await pizzaCollecton.findOneAndDelete({
    _id: new ObjectId(id),
  });
  res.send(result);
});

app.get("/", (req: Request, res: Response) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})
