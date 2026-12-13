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

app.post("/add-pizza", async (req, res) => {
  const data = req.body;
  const result = await pizzaCollecton.insertOne(data);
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
  const { _id, ...updates } = req.body ?? {};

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
