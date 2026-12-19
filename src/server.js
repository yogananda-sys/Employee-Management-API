require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { createClient } = require("@supabase/supabase-js");

const app = express();

app.use(cors());
app.use(express.json({ limit: "10kb" }));

// Supabase connection
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

// Validate employee input
function validateEmployee(data, partial = false) {
  const errors = [];

  const fields = ["name", "email", "department", "salary", "status"];

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return ["Request body must be a JSON object"];
  }

  if (!partial) {
    for (const field of fields) {
      if (data[field] === undefined) {
        errors.push(`${field} is required`);
      }
    }
  }

  if (
    data.name !== undefined &&
    (typeof data.name !== "string" || !data.name.trim())
  ) {
    errors.push("Invalid employee name");
  }

  if (
    data.email !== undefined &&
    (typeof data.email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))
  ) {
    errors.push("Invalid email address");
  }

  if (
    data.department !== undefined &&
    (typeof data.department !== "string" || !data.department.trim())
  ) {
    errors.push("Invalid department");
  }

  if (
    data.salary !== undefined &&
    (typeof data.salary !== "number" ||
      !Number.isFinite(data.salary) ||
      data.salary < 0)
  ) {
    errors.push("Salary must be a non-negative number");
  }

  if (
    data.status !== undefined &&
    !["Available", "Busy", "On Leave"].includes(data.status)
  ) {
    errors.push("Status must be Available or Busy or On Leave");
  }

  for (const key of Object.keys(data)) {
    if (!fields.includes(key)) {
      errors.push(`Unknown field: ${key}`);
    }
  }

  return errors;
}

// Check ID
function validId(id) {
  return /^\d+$/.test(id) && Number(id) > 0;
}

// Health check
app.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "Employee API is running",
  });
});

// 1. Get all employees
app.get("/api/employees", async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 5));
    console.log(page + "---" + limit);

    const search = String(req.query.search || "").trim();
    const department = String(req.query.department || "");

    const status = String(req.query.status || "");

    let query = supabase.from("employees").select("*", { count: "exact" });

    if (department && department !== "All") {
      query = query.eq("department", department);
    }

    if (status && status !== "All") {
      query = query.eq("status", status);
    }

    if (search) {
      query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
    }

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, error, count } = await query
      .order("id", { ascending: true })
      .range(from, to);

    if (error) throw error;

    const total = count ?? 0;

    res.status(200).json({
      success: true,
      employees: data ?? [],
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("GET EMPLOYEES ERROR:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch employees",
      error: error.message,
      code: error.code,
    });
  }
});

// 2. Get employee by ID
app.get("/api/employees/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID",
      });
    }

    const { data, error } = await supabase
      .from("employees")
      .select("*")
      .eq("id", req.params.id)
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    res.json({
      success: true,
      employee: data,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Unable to fetch employee",
    });
  }
});

// 3. Add employee
app.post("/api/employees", async (req, res) => {
  try {
    const errors = validateEmployee(req.body);

    if (errors.length) {
      return res.status(400).json({
        success: false,
        errors,
      });
    }

    const employee = {
      name: req.body.name.trim(),
      email: req.body.email.trim().toLowerCase(),
      department: req.body.department.trim(),
      salary: req.body.salary,
      status: req.body.status,
    };

    const { data, error } = await supabase
      .from("employees")
      .insert(employee)
      .select()
      .single();

    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          success: false,
          message: "Email already exists",
        });
      }
      throw error;
    }

    res.status(201).json({
      success: true,
      message: "Employee created successfully",
      employee: data,
    });
  } catch (error) {
    console.error("CREATE EMPLOYEE ERROR:", error);

    res.status(500).json({
      success: false,
      message: "Unable to create employee",
      error: error.message,
      code: error.code,
    });
  }
});

// 4. Update employee
app.put("/api/employees/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID",
      });
    }

    const errors = validateEmployee(req.body);

    if (errors.length) {
      return res.status(400).json({
        success: false,
        errors,
      });
    }

    const employee = {
      name: req.body.name.trim(),
      email: req.body.email.trim().toLowerCase(),
      department: req.body.department.trim(),
      salary: req.body.salary,
      status: req.body.status,
    };

    const { data, error } = await supabase
      .from("employees")
      .update(employee)
      .eq("id", req.params.id)
      .select()
      .maybeSingle();

    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          success: false,
          message: "Email already exists",
        });
      }
      throw error;
    }

    if (!data) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    res.json({
      success: true,
      message: "Employee updated successfully",
      employee: data,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Unable to update employee",
    });
  }
});

// 5. Delete employee
app.delete("/api/employees/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID",
      });
    }

    const { data, error } = await supabase
      .from("employees")
      .delete()
      .eq("id", req.params.id)
      .select()
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    res.json({
      success: true,
      message: "Employee deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Unable to delete employee",
    });
  }
});

// Invalid route
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found",
  });
});

// Start server
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Employee API running on port ${PORT}`);
});
