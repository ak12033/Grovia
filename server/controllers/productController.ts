import { Request, Response } from "express";
import { prisma } from "../config/prisma.js";

//GET /api/products/flash-deals
export const getFlashDeals = async (req: Request, res: Response) => {
  const products = await prisma.product.findMany({
    where: { stock: { gt: 0 } },
  });

  // Biggest discounts first
  const deals = products
    .map(withDiscount)
    .sort((a, b) => b.discount - a.discount)
    .slice(0, 8);
  res.json({ products: deals });
};

const withDiscount = (p: any) => ({
  ...p,
  discount:
    p.originalPrice > p.price
      ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
      : 0,
});

// Keep only known product fields and check their values.
// When `partial` is true (updates), missing fields are allowed.
const parseProduct = (body: any, partial: boolean) => {
  const data: any = {};
  const input = body ?? {};

  for (const key of ["name", "image", "category"]) {
    if (input[key] === undefined && partial) continue;
    if (typeof input[key] !== "string" || !input[key].trim()) {
      return { error: `Please provide a valid ${key}` };
    }
    data[key] = input[key];
  }

  for (const key of ["description", "unit"]) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "string") return { error: `Invalid ${key}` };
    data[key] = input[key];
  }

  for (const key of ["price", "originalPrice", "stock"]) {
    if (input[key] === undefined && (partial || key !== "price")) continue;
    const value = input[key];
    const valid =
      key === "stock" ? Number.isSafeInteger(value) : Number.isFinite(value);
    if (!valid || value < 0) {
      return { error: `Please provide a valid ${key}` };
    }
    data[key] = value;
  }

  if (input.isOrganic !== undefined) data.isOrganic = Boolean(input.isOrganic);
  return { data };
};

// GET /api/products
export const getProducts = async (req: Request, res: Response) => {
  const { category, search, minPrice, maxPrice, sort, organic, inStock } =
    req.query;

  const where: any = {};
  if (category && category !== "all") where.category = String(category);
  if (search) where.name = { contains: String(search), mode: "insensitive" };
  if (organic === "true") where.isOrganic = true;
  if (inStock === "true") where.stock = { gt: 0 };

  const min = Number(minPrice);
  const max = Number(maxPrice);
  if (minPrice && Number.isFinite(min)) where.price = { gte: min };
  if (maxPrice && Number.isFinite(max)) {
    where.price = { ...where.price, lte: max };
  }

  const sortOptions: Record<string, any> = {
    price_asc: { price: "asc" },
    price_desc: { price: "desc" },
    "price-low": { price: "asc" },
    "price-high": { price: "desc" },
    rating: { rating: "desc" },
    name: { name: "asc" },
  };
  // id keeps the order stable between pages when values are equal
  const orderBy = [
    sortOptions[String(sort)] ?? { createdAt: "desc" },
    { id: "asc" },
  ];

  // Without a limit every matching product is returned (used by the admin list)
  const limit = Math.min(Math.floor(Number(req.query.limit)) || 0, 100);
  const page = Math.max(Math.floor(Number(req.query.page)) || 1, 1);

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy,
      ...(limit > 0 && { skip: (page - 1) * limit, take: limit }),
    }),
    prisma.product.count({ where }),
  ]);

  res.json({
    products: products.map(withDiscount),
    total,
    pages: limit > 0 ? Math.max(Math.ceil(total / limit), 1) : 1,
  });
};

// GET /api/products/:id

export const getProduct = async (req: Request, res: Response) => {
  const product = await prisma.product.findUnique({
    where: { id: req.params.id as string },
  });

  if (!product) {
    res.status(404).json({ message: "Product not found" });
    return;
  }

  res.json({ product: withDiscount(product) });
};

// POST /api/products
export const createProduct = async (req: Request, res: Response) => {
  const { data, error } = parseProduct(req.body, false);
  if (error) return res.status(400).json({ message: error });

  const product = await prisma.product.create({ data });

  res.status(201).json({ product });
};

// PUT /api/products/:id
export const updateProduct = async (req: Request, res: Response) => {
  const { data, error } = parseProduct(req.body, true);
  if (error) return res.status(400).json({ message: error });

  const id = req.params.id as string;
  const existing = await prisma.product.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ message: "Product not found" });

  const product = await prisma.product.update({ where: { id }, data });
  res.json({ product });
};

// DELETE /api/products/:id
// Marks the product as out of stock, so past orders keep working
export const deleteProduct = async (req: Request, res: Response) => {
  const { count } = await prisma.product.updateMany({
    where: { id: req.params.id as string },
    data: { stock: 0 },
  });
  if (count === 0) return res.status(404).json({ message: "Product not found" });
  res.json({ message: "Product Updated" });
};
