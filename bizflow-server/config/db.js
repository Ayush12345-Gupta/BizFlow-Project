import mongoose from 'mongoose';

const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    throw new Error('MONGO_URI is not defined in environment variables');
  }

  const parsedTimeout = Number(process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS);
  const serverSelectionTimeoutMS = Number.isInteger(parsedTimeout) && parsedTimeout > 0
    ? parsedTimeout
    : 10000;

  mongoose.set('strictQuery', true);
  const conn = await mongoose.connect(mongoUri, { serverSelectionTimeoutMS });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
};

export async function disconnectDB() {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.connection.close();
}

export default connectDB;
