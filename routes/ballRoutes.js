
const express = require("express");

const router = express.Router();

const {
    getBalls
} = require("../controllers/ballController");

// Get missed balls after a sequence number
router.get("/:id/balls", getBalls);

module.exports = router;
