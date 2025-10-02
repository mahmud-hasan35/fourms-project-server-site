const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const admin = require("firebase-admin");

const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY)
console.log("Stripe Key:", process.env.STRIPE_SECRET_KEY);
const port = process.env.PORT || 5000;
const app = express();

app.use(cors());
app.use(express.json());

const decodedkey = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8');
const serviceAccount = JSON.parse(decodedkey);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});


const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.vk0f9.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: false,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // await client.connect();
    console.log("✅ MongoDB Connected");

    const db = client.db("forumDB");
    const usersCollection = db.collection("users");
    const postCollection = db.collection("post");
    const commentCollection = db.collection("comment");
    const announcementCollection = db.collection("announcements");
    const tagCollection = db.collection("tags");
    const reportCollection = db.collection("report");



    // custom middlewares 
const verifyFBToken = async (req, res, next) => {
  
  const authHeader = req.headers.authorization;
  
  if (!authHeader)  return res.status(401).send({ message: 'Unauthorized access' });

  const token = authHeader.split(' ')[1];
  if (!token) {
   return  res.status(401).send({ message: 'Unauthorized access' });
  } 

  // verify token //
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  } 
  catch (error) {
     console.error('Token verification failed:', error);
    return res.status(403).send({ message: 'Forbidden access' });
  }
};


// const verifyEmail = (req, res, next) => {
//   const paramEmail = req.params?.email;
//   const decodedEmail = req?.decoded?.email;

//   console.log("params",paramEmail,"doked",decodedEmail );
  
//   if (paramEmail && paramEmail !== decodedEmail) {
//     return res.status(403).send({ message: "Forbidden access" });
//   }
//   next();
// };


    const verifyAdmin = async (req, res, next) => {
    const email = req.decoded?.email; 
    
    if (!email) return res.status(403).send({ message: 'Forbidden: No email' });

    const user = await usersCollection.findOne({ email });
    if (user?.role !== 'admin') {
      return res.status(403).send({ message: 'Forbidden: Not admin' });
    }

    next();
   };

    // --- USER ROUTES ---
    

    // Add new user
    app.post("/users", async (req, res) => {
      try {
        const email = req.body.email;
        const existingUser = await usersCollection.findOne({ email });
        if (existingUser) {
          return res.status(200).send({ message: "User already exists", inserted: false });
        }
        const result = await usersCollection.insertOne(req.body);
        res.send({ inserted: true, insertedId: result.insertedId });
      } catch (error) {
        console.error("Error inserting user:", error.message);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });

// users email //

app.get('/users/:email',verifyFBToken,  async (req, res) => {
      try {
        const email = req.params.email;
        
        
        const user = await usersCollection.findOne({ email });
        
        if (!user) {
          return res.status(404).send({ message: 'User not found' });
        }
        res.send(user);
      } catch (error) {
        console.error("❌ Error fetching user by email:", error.message);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });




    // Update user profile
app.put("/users/:email", verifyFBToken, async (req, res) => {
  try {
    const email = req.params.email;
    const userData = req.body;

    const result = await usersCollection.updateOne(
      { email },
      { $set: userData }
    );

    res.send(result);
  } catch (error) {
    console.error("❌ Failed to update user:", error.message);
    res.status(500).send({ message: "Internal Server Error" });
  }
});



        // Get user role (protected route)

    app.get("/user/role/:email",verifyFBToken, async (req, res) => {
      try {
        const email = req.params.email.trim();
        console.log(email);
        
        
        const user = await usersCollection.findOne({ email });
        console.log(user);
        
       
        if (!user) return res.status(404).send({ message: "User not found" });
        res.send({ role: user.role || "user" });
      } catch (error) {
        console.error("Error fetching user role:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

 app.get("/post")


  //  post user email //

// 🛡️ Middleware: verifyFBToken must be working
app.get("/posts/user/:email", verifyFBToken, async (req, res) => {
  try {
    const email = req.params.email;

    // 1️⃣ Fetch user posts
    const posts = await postCollection
      .find({ authorEmail: email })
      .sort({ createdAt: -1 })
      .toArray();

    // 2️⃣ Post IDs for comment count lookup
    const postIds = posts.map((post) => post._id);

    // 3️⃣ Aggregate comments per post
    const commentCounts = await commentCollection
      .aggregate([
        { $match: { postId: { $in: postIds } } },
        { $group: { _id: "$postId", count: { $sum: 1 } } },
      ])
      .toArray();

    // 4️⃣ Convert to map for quick lookup
    const commentCountMap = {};
    commentCounts.forEach(({ _id, count }) => {
      commentCountMap[_id.toString()] = count;
    });

    // 5️⃣ Add `commentCount` to each post
    const postsWithCounts = posts.map((post) => ({
      ...post,
      commentCount: commentCountMap[post._id.toString()] || 0,
    }));

    // 6️⃣ Total Post Count
    const postCount = posts.length;

    res.send({ postCount, posts: postsWithCounts });
  } catch (error) {
    console.error("❌ Error fetching user posts:", error.message);
    res.status(500).send({ message: "Internal Server Error" });
  }
});





    


    // --- POST ROUTES ---


    app.get('/posts', async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = 5;
        const skip = (page - 1) * limit;
        const sortBy = req.query.sort; // 'popularity' or 'newest'
    
        let posts = [];
        const total = await postCollection.countDocuments();
    
        if (sortBy === "popularity") {
          
          const pipeline = [
            {
              $addFields: {
                voteDifference: { $subtract: ["$upVote", "$downVote"] }
              }
            },
            { $sort: { voteDifference: -1 } },
            { $skip: skip },
            { $limit: limit }
          ];
    
          posts = await postCollection.aggregate(pipeline).toArray();
        } else {
        
          posts = await postCollection
            .find({})
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        }
    
        res.send({ posts, total });
      } catch (error) {
        console.error("Error fetching posts:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });
    
// Add a new tag if it's not already in use
app.post('/tags', async (req, res) => {
  const { name } = req.body;
  try {
    const existingTag = await tagCollection.findOne({ name });
    if (existingTag) {
      return res.status(400).json({ message: 'A tag with this name already exists.' });
    }
    const result = await tagCollection.insertOne({ name });
    res.status(201).json({ message: 'Tag added successfully', tag: { name, _id: result.insertedId } });
  } catch (error) {
    console.error("Error in /tags POST:", error);
    res.status(500).json({ message: 'An error occurred on the server' });
  }
});


    

    app.get('/tags-all', async (req, res) => {
      try {
        const tagsCursor = await tagCollection.find({}, { projection: { name: 1, _id: 0 } });
        const tagsArray = await tagsCursor.toArray();
        res.send(tagsArray.map(tag => tag.name));
      } catch (error) {
        console.error("Error in /tags-all:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });
    
     
    
  

    // app.get('/posts/search', async (req, res) => {
    //   try {
    //      const tagQuery = req.query.tag;
    //      if (!tagQuery) return res.status(400).send({ message: "Tag is required" });
   
        
    //      const searchTerms = tagQuery
    //         .toLowerCase()
    //         .split(" ")
    //         .map(t => t.trim())
    //         .filter(Boolean);
   
    //      let query = {};
   
    //      if (searchTerms.length === 1) {
          
    //         query = { tags: { $in: searchTerms } };
    //      } else if (searchTerms.length > 1) {
          
    //         query = { tags: { $all: searchTerms } };
    //      }
   
    //      const posts = await postCollection
    //         .find(query)
    //         .sort({ createdAt: -1 })
    //         .toArray();
   
    //      res.send(posts);
    //   } catch (error) {
    //      console.error("Error searching posts:", error);
    //      res.status(500).send({ message: "Internal Server Error" });
    //   }
    // });
   
app.get('/posts/search', async (req, res) => {
  try {
    const tagQuery = req.query.tag;
    if (!tagQuery) {
      return res.status(400).send({ message: "Tag is required" });
    }

    const regex = new RegExp(`^${tagQuery}`, 'i');

    const posts = await postCollection
      .find({
        $or: [
          { tags: { $elemMatch: { $regex: regex } } }, 
          { tags: { $regex: regex } } 
        ]
      })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(posts);
  } catch (error) {
    console.error("Error searching posts:", error);
    res.status(500).send({ message: "Internal Server Error" });
  }
});



    
  app.get("/posts/:id", async (req, res) => {
   try {
     const id = req.params.id;
     if (!ObjectId.isValid(id))
       return res.status(400).send({ message: "Invalid post ID" });

     const post = await postCollection.findOne({ _id: new ObjectId(id) });
     if (!post) return res.status(404).send({ message: "Post not found" });

     res.send(post);
   } catch (error) {
    console.error("Error fetching post detail:", error);
    res.status(500).send({ message: "Internal Server Error" });
   }
  });

   // Add new post
   app.post("/posts",verifyFBToken, async (req, res) => {
    try {
      const post = req.body;
      post.createdAt = new Date();
      post.upVote = 0;
      post.downVote = 0;
      post.upVoters = [];
     post.downVoters = [];

      const result = await postCollection.insertOne(post);
     res.send(result);
    } catch (error) {
    console.error("Error adding post:", error);
    res.status(500).send({ message: "Internal Server Error" });
    }
   });

// Upvote a post
  app.patch("/posts/:id/upvote", async (req, res) => {
   try {
    const postId = req.params.id;
    const { userEmail } = req.body;

    if (!userEmail) return res.status(400).send("User email required");

    const post = await postCollection.findOne({ _id: new ObjectId(postId) });
    if (!post) return res.status(404).send("Post not found");

    const alreadyUp = post.upVoters?.includes(userEmail);
    const alreadyDown = post.downVoters?.includes(userEmail);

    if (alreadyUp) {
      return res.status(200).send({ message: "Already upvoted" });
    }

    const updateQuery = {
      $addToSet: { upVoters: userEmail },
      $inc: { upVote: 1 },
    };

    if (alreadyDown) {
      updateQuery.$pull = { downVoters: userEmail };
      updateQuery.$inc.downVote = -1;
    }

    await postCollection.updateOne({ _id: new ObjectId(postId) }, updateQuery);
    res.send({ message: "Upvoted successfully" });
   } catch (error) {
     console.error("Upvote error:", error);
     res.status(500).send("Internal server error");
   }
  });

// Downvote a post
app.patch("/posts/:id/downvote", async (req, res) => {
  try {
    const postId = req.params.id;
    const { userEmail } = req.body;

    if (!userEmail) return res.status(400).send("User email required");

    const post = await postCollection.findOne({ _id: new ObjectId(postId) });
    if (!post) return res.status(404).send("Post not found");

    const alreadyUp = post.upVoters?.includes(userEmail);
    const alreadyDown = post.downVoters?.includes(userEmail);

    if (alreadyDown) {
      return res.status(200).send({ message: "Already downvoted" });
    }

    const updateQuery = {
      $addToSet: { downVoters: userEmail },
      $inc: { downVote: 1 },
    };

    if (alreadyUp) {
      updateQuery.$pull = { upVoters: userEmail };
      updateQuery.$inc.upVote = -1;
    }

    await postCollection.updateOne({ _id: new ObjectId(postId) }, updateQuery);
    res.send({ message: "Downvoted successfully" });
  } catch (error) {
    console.error("Downvote error:", error);
    res.status(500).send("Internal server error");
  }
});

    

    // Get posts sorted by popularity (upVote - downVote) descending
    app.get('/posts/popular', async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = 5;
        const skip = (page - 1) * limit;
    
        const pipeline = [
          {
            $addFields: {
              voteDifference: { $subtract: ["$upVote", "$downVote"] }
            }
          },
          {
            $sort: { voteDifference: -1 }
          },
          { $skip: skip },
          { $limit: limit }
        ];
    
        const popularPosts = await postCollection.aggregate(pipeline).toArray();
        const total = await postCollection.countDocuments();
    
        res.send({ posts: popularPosts, total });
      } catch (error) {
        console.error("Error fetching popular posts:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });
    
    // Get comment count by post title
    app.get('/comments/count/:title', async (req, res) => {
      try {
        const title = req.params.title;
        const count = await commentCollection.countDocuments({ postTitle: title });
        res.send({ count });
      } catch (error) {
        console.error("Error fetching comment count:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

    // Get comments by post title
    app.get('/comments/:title', async (req, res) => {
      try {
        const title = req.params.title;
        const comments = await commentCollection.find({ postTitle: title }).toArray();
        res.send(comments);
      } catch (error) {
        console.error("Error fetching comments:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });


    // Get announcements count
    app.get('/announcements/count', async (req, res) => {
      try {
        const count = await announcementCollection.countDocuments();
        res.send({ count });
      } catch (error) {
        console.error("Error fetching announcements count:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

    // Get all announcements
    app.get('/announcements', async (req, res) => {
      try {
        const announcements = await announcementCollection.find({}).toArray();
        
        res.send(announcements);
      } catch (error) {
        console.error("Error fetching announcements:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

    app.post('/announcements',  async (req, res) => {
      try {
        const { authorImage, authorName, title, description } = req.body;
    
        if (!authorImage || !authorName || !title || !description) {
          return res.status(400).json({ message: 'সব ফিল্ড পূরণ করুন' });
        }
    
        const announcement = {
          authorImage,
          authorName,
          title,
          description,
          createdAt: new Date(),
        };
    
        const result = await announcementCollection.insertOne(announcement);
        res.status(201).json({ message: 'অ্যানাউন্সমেন্ট সফলভাবে যোগ করা হয়েছে', insertedId: result.insertedId });
      } catch (error) {
        res.status(500).json({ message: 'অ্যানাউন্সমেন্ট যোগ করতে সমস্যা হয়েছে' });
      }
    });
    

      
      // ✅ Pagination সহ User Posts API
    app.get('/user/posts',verifyFBToken, async (req, res) => {
       try {
         const email = req.query.email;
          
         const page = parseInt(req.query.page) || 1;
         const limit = parseInt(req.query.limit) || 10;
         const skip = (page - 1) * limit;
         const totalPosts = await postCollection.countDocuments({ authorEmail: email });

         const posts = await postCollection
           .find({ authorEmail: email })
           .sort({ createdAt: -1 }) 
           .skip(skip)
           .limit(limit)
           .toArray();

         res.json({ posts, totalPosts });
      } catch (error) {
         console.error(error);
         res.status(500).json({ error: error.message });
      }
    });


    //make adnmin
    app.get('/users',  async (req, res) => {
      const { search } = req.query;
    
      let query = {};
      if (search) {
      
        query = { email: { $regex: search, $options: 'i' } };
      }
    
      try {
        const users = await usersCollection.find(query).toArray();
        res.json(users);
      } catch (error) {
        res.status(500).json({ message: 'ইউজার লিস্ট আনা যায়নি' });
      }
    });
       
    
 
    app.patch('/users/:id/make-admin',verifyFBToken,verifyAdmin, async (req, res) => {
      const { id } = req.params;
    
      try {
        const result = await usersCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { role: 'admin' } }
        );
    
        if (result.modifiedCount > 0) {
          res.json({ message: 'Admin Roll succesfull' });
        } else {
          res.status(404).json({ message: 'dont get any user' });
        }
      } catch (error) {
        res.status(500).json({ message: 'sorry problem remove of admin' });
      }
    });  

    app.patch('/users/:id/remove-admin',verifyFBToken,verifyAdmin, async (req, res) => {
      const { id } = req.params;

      try {
       const result = await usersCollection.updateOne(
         { _id: new ObjectId(id) },
         { $set: { role: 'user' } }
       );

        if (result.modifiedCount > 0) {
           res.json({ message: 'Admin Roll succesfull' });
        } else {
         res.status(404).json({ message: 'dont get any user' });
       }
     } catch (error) {
     res.status(500).json({ message: 'sorry problem remove of admin' });
    }
   });



    app.get('/user/role/:email', verifyFBToken, async (req, res) => {
      try {
        const email = req.params.email;
        const user = await usersCollection.findOne({ email });
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json({ role: user.role || 'user' });
      } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
      }
    });


    //  mamber ship
  
    //pymant 
    app.post("/create-payment-intent",verifyFBToken, async (req, res) => {
      const { price } = req.body;
      console.log("pmant", price);
      
   
      try {
         const paymentIntent = await stripe.paymentIntents.create({
            amount: price * 100, // Stripe uses cents
            currency: "usd",
            payment_method_types: ["card"],
         });
   
         res.send({ clientSecret: paymentIntent.client_secret });
      } catch (error) {
         res.status(500).send({ error: error.message });
      }
    });
   
   
       // PATCH /users/upgrade
       app.patch("/users/upgrade",verifyFBToken, async (req, res) => {
         const { email } = req.body;
      
        try {
          const result = await usersCollection.updateOne(
            { email },
            {
              $set: {
                badges: "gold",
                isMember: true,
              },
            }
          );
      
          res.send(result);
        } catch (error) {
          res.status(500).send({ error: error.message });
        }
      });
      
       // 1. Get all posts by user email
      app.get("/posts", async (req, res) => {
        const email = req.query.email;
        const posts = await postCollection.find({ authorEmail: email }).toArray();
        res.send(posts);
     });

     // 2. Delete a post
     app.delete("/posts/:id", async (req, res) => {
        const id = req.params.id;
        const result = await postCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
     });

     // 4. Add a comment (already used on frontend likely)
     
     app.post("/comments", async (req, res) => {
      try {
         const comment = req.body;
         if (ObjectId.isValid(comment.postId)) {
            comment.postId = new ObjectId(comment.postId);
         } else {
            return res.status(400).send({ error: "Invalid postId" });
         }
   
         comment.createdAt = new Date();
         const result = await commentCollection.insertOne(comment);
         console.log("Inserted Comment:", result);
         res.send(result);
      } catch (error) {
         console.error("Error inserting comment:", error);
         res.status(500).send({ error: "Comment insert failed" });
      }
     });
  

      

  // GET /comments?page=1&limit=10
   app.get('/comments', async (req, res) => {
   try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const skip = (page - 1) * limit;

      const comments = await commentCollection.find().skip(skip).limit(limit).toArray();
      const total = await commentCollection.countDocuments();

      res.send({ comments, total });
   } catch (error) {
      console.error("Error fetching comments:", error);
      res.status(500).send({ message: "Failed to fetch comments" });
   }
  });



     // 5. Report a comment
     app.post("/report-comment",verifyFBToken, async (req, res) => {
        const { commentId, feedback } = req.body;
        const comment = await commentCollection.findOne({ _id: new ObjectId(commentId) });

        if (!comment) return res.status(404).send({ message: "Comment not found" });

        const report = {
           commentId: comment._id,
           postId: comment.postId,
           userEmail: comment.userEmail,
           userName: comment.userName,
           commentText: comment.comment,
           feedback,
           createdAt: new Date(),
        };

        const result = await reportCollection.insertOne(report);
        res.send(result);
     });


     app.get("/reported-comments", verifyAdmin,  async (req, res) => { 
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const skip = (page - 1) * limit;

      const total = await reportCollection.countDocuments();
      const reports = await reportCollection
      .find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

      res.send({ reports, total });
    });

 
    
        // Delete comment by ID
     app.delete('/comments/:id', async (req, res) => {     
      const id = req.params.id;
      const result = await commentCollection.deleteOne({ _id: new ObjectId(id) });
      res.send(result);
    });

        
     app.delete('/reported-comments/:id',verifyFBToken, verifyAdmin, async (req, res) => {     
       const id = req.params.id;
       const result = await reportCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
     });
  
          // Optional: Ban user based on comment (simple example)
     app.post('/ban-user-by-comment/:commentId', async (req, res) => {
       const commentId = req.params.commentId;
       const comment = await commentCollection.findOne({ _id: new ObjectId(commentId) });

      if (comment) {
       await usersCollection.updateOne(
        { email: comment.userEmail },
        { $set: { banned: true } }
       );
        res.send({ message: 'User banned successfully' });
      } else {
        res.status(404).send({ message: 'Comment not found' });
      }
     });
      
    
    
    
     app.get("/admin-stats",verifyFBToken,verifyAdmin, async (req, res) => {
      const users = await usersCollection.estimatedDocumentCount();
      const posts = await postCollection.estimatedDocumentCount();
      const comments = await commentCollection.estimatedDocumentCount();
    
      res.send({ users, posts, comments });
     });
    




  } catch (error) {
    console.error('❌ MongoDB error:', error);
  }
}
run().catch(console.dir);



app.get('/', (req, res) => {
  res.send('Backend is working!');
});

app.listen(port, () => {
  console.log(`🚀 Server running at on port ${port}`);
});
