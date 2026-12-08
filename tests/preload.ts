// Test preload: isolate every test process from the real database and app env.
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
