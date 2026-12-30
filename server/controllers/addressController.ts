// Get user addresses

import { Request, Response } from "express";
import { prisma } from "../config/prisma.js";

// GET /api/addresses
export const getAddresses = async (req: Request, res: Response) => {
  const addresses = await prisma.address.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "asc" },
  });
  res.json({ addresses });
};

// Add address 
// POST /api/addresses
export const addAddress = async (req: Request, res: Response) => {
  const { label, address, city, state, zip, isDefault, lat, lng } = req.body;

  //   Require coordinates
  if (lat == null || lng == null) {
    return res.status(400).json({
      message:
        "Location coordinates are required. Please allow location access.",
    });
  }
  if (!label || !address || !city || !state || !zip) {
    return res.status(400).json({ message: "Please provide all fields" });
  }

  const currentAddresses = await prisma.address.findMany({
    where: { userId: req.user!.id },
  });

  let makeDefault = isDefault;
  if (currentAddresses.length === 0) makeDefault = true;

  if (makeDefault) {
    await prisma.address.updateMany({
      where: { userId: req.user!.id },
      data: { isDefault: false },
    });
  }
  await prisma.address.create({
    data: {
      userId: req.user!.id,
      label,
      address,
      city,
      state,
      zip,
      isDefault: makeDefault,
      lat: Number(lat),
      lng: Number(lng),
    },
  });

  const addresses = await prisma.address.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "asc" },
  });
  res.status(201).json({ addresses });
};

// Update address
// PUT /api/addresses/:id
export const updateAddress = async (req: Request, res: Response) => {
  const { label, address, city, state, zip, isDefault, lat, lng } = req.body;

  //   Require coordinates
  if (lat == null || lng == null) {
    return res.status(400).json({
      message:
        "Location coordinates are required. Please allow location access.",
    });
  }

  // Only the owner may edit an address
  const existing = await prisma.address.findFirst({
    where: { id: req.params.id as string, userId: req.user!.id },
  });
  if (!existing) {
    return res.status(404).json({ message: "Address not found" });
  }

  if (isDefault) {
    await prisma.address.updateMany({
      where: { userId: req.user!.id },
      data: { isDefault: false },
    });
  }

  const data: any = {};
  if (label) data.label = label;
  if (address) data.address = address;
  if (city) data.city = city;
  if (state) data.state = state;
  if (zip) data.zip = zip;
  if (isDefault !== undefined) data.isDefault = isDefault;
  data.lat = Number(lat);
  data.lng = Number(lng);

  await prisma.address.update({ where: { id: existing.id }, data });

  const addresses = await prisma.address.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "asc" },
  });

  res.json({ addresses });
};

// Delete address
// DELETE /api/addresses/:id
export const deleteAddress = async (req: Request, res: Response) => {
  // Only the owner may delete an address
  const { count } = await prisma.address.deleteMany({
    where: { id: req.params.id as string, userId: req.user!.id },
  });
  if (count === 0) {
    return res.status(404).json({ message: "Address not found" });
  }

  const addresses = await prisma.address.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "asc" },
  });
  res.json({ addresses });
};
